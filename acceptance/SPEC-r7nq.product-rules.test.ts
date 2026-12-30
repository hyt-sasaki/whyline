// SPEC-r7nq: the rules a product writes in its own rules/ run, not only the ones the kit ships.
// One test on purpose: while SPEC-r7nq is pending, every pending test must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, GROUP, KIT, kitCopy, ledger, makeRepo } from "./run.ts";
import { whyline } from "./route.ts";

const FILE = "rules/REQ-0001.no-budget.rq";
const RULED = `nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule"}`;
const kitRules = readdirSync(join(KIT, "rules")).filter((name) => name.endsWith(".rq")).length;

/** A rule that reads the ledger: every active goal whose title is not "ok" is a violation. */
const rule = (columns = "?id ?message ?fix") => `PREFIX : <urn:harness:>
SELECT ${columns} WHERE {
  ?goal a :Goal ; :id ?id ; :title ?title .
  FILTER(?title != "ok")
  BIND("題が違います" AS ?message)
  BIND("題を ok にしてください" AS ?fix)
}
`;

const check = (files: Record<string, string>, goal = GOAL) => whyline(makeRepo({
  "ledger/ledger.cue": ledger(goal, RULED, GROUP),
  "ledger/paths.cue": ledger(`paths: "ledger/": "free"`, `paths: "rules/": "check"`),
  ...files,
}), "check");

test("製品の rules/ にある規則を実行し、読めない規則は合格にしない", async (t) => {
  const [found, clean, broken, noFix, others] = await Promise.all([
    check({ [FILE]: rule() }),
    check({ [FILE]: rule() }, GOAL.replace('title: "g"', 'title: "ok"')),
    check({ [FILE]: "これは SPARQL ではない\n" }),
    check({ [FILE]: rule("?id ?message") }),
    check({ [FILE]: rule(), "rules/drafts/REQ-0001.draft.rq": "読めない\n", "rules/draft.rq": "読めない\n" }, GOAL.replace('title: "g"', 'title: "ok"')),
  ]);

  assert.equal(found.status, 1, found.stderr);
  assert.deepEqual(found.lines.map((line) => JSON.parse(line)), [
    { rule: "REQ-0001", verdict: "violation", id: "GOAL-0001", message: "題が違います", fix: "題を ok にしてください" },
    { rules: kitRules + 1, violations: 1 },
  ]);

  assert.equal(clean.status, 0, clean.stderr);
  assert.deepEqual(clean.lines.map((line) => JSON.parse(line)), [{ rules: kitRules + 1, violations: 0 }]);

  for (const run of [broken, noFix]) {
    assert.equal(run.status, 2, run.stderr);
    assert.deepEqual(run.lines, []);
    assert.ok(run.stderr.includes(FILE), run.stderr);
  }

  // A file in a folder below, or without an ID in its name, verifies no requirement, so it is not a rule.
  assert.equal(others.status, 0, others.stderr);

  // In the kit's own repository, rules/ is the kit's: each rule still runs once.
  const cwd = kitCopy(t);
  const kit = spawnSync(process.execPath, ["src/main.ts", "check"], { cwd, encoding: "utf8" });
  assert.equal(JSON.parse(kit.stdout.trim().split("\n").at(-1)!).rules, kitRules, kit.stderr);
});
