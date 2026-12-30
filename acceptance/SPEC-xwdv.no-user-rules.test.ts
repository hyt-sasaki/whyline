// SPEC-xwdv: rules in the user's own rules/ are not read, so they verify nothing. Only the kit's repository can use "rule".
// One test on purpose: while SPEC-xwdv is pending, every pending test must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, GROUP, REQ, assertClean, check, kitCopy, ledger, makeRepo, violations } from "./run.ts";

const RULE = "PREFIX : <urn:harness:>\nSELECT ?id ?message ?fix WHERE { FILTER(false) }\n";
const FILE = "rules/REQ-0002.shape.rq";
const RULED = `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule"}`;

test("利用者の rules/ は読まず、verify が rule の要件を違反にする", (t) => {
  for (const body of [RULE, "これは SPARQL ではない\n"]) {
    const found = violations(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, RULED), [FILE]: body })));
    assert.deepEqual(found.map(({ rule, id }) => [rule, id]), [["REQ-f8py", "REQ-0002"]]);
    assert.match(found[0]!.fix, /test.*manual/);
  }
  // Neither the name nor the content of a leftover file matters.
  assertClean(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP), "rules/REQ-zzzz.x.rq": "読めない\n" })));

  // The kit's own repository still reads its rules/: its requirements stay verified, and a stray file is reported.
  const kit = kitCopy(t);
  writeFileSync(join(kit, "rules/REQ-zzzz.x.rq"), RULE);
  const run = spawnSync(process.execPath, ["src/main.ts", "check"], { cwd: kit, encoding: "utf8" });
  const lines = run.stdout.trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(lines.slice(0, -1).map(({ rule, message }) => [rule, message.includes("REQ-zzzz")]), [["REQ-nwaz", true]], run.stderr);
});
