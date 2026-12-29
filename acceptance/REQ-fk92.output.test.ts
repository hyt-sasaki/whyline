// REQ-fk92: one violation is one JSON line (rule, verdict, id, message, fix).
// Exit code 0 = none found, 1 = violations, 2 = cannot evaluate.
// When check exits 2 is up to the REQs that state the conditions (REQ-zdez), and their tests check it.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, REQ, GROUP, KIT, check, ledger, makeRepo, violations, type Run } from "./run.ts";

function assertSummary(run: Run, count: number) {
  const summary = JSON.parse(run.lines[run.lines.length - 1]);
  assert.deepEqual(Object.keys(summary).sort(), ["rules", "violations"]);
  assert.ok(Number.isInteger(summary.rules));
  assert.equal(summary.violations, count);
}

test("a clean ledger exits 0 with only the summary line", () => {
  const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP) }));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.lines.length, 1, "summary line only");
  assertSummary(run, 0);
});

// fixtures/ runs each rule by itself. If check skipped a rule, every other check would still pass.
test("check runs every rule in rules/ and exits 1", () => {
  const reqs = readdirSync(join(KIT, "rules")).filter((name) => name.endsWith(".rq")).map((name) => name.split(".")[0]);
  // One run for all rules: give each fixture its own IDs. REQ-d6aq needs a ledger without an active GOAL.
  const files = reqs.map((req, i) => [`ledger/fail${i}.cue`,
    readFileSync(join(KIT, "fixtures", req, "fail.cue"), "utf8")
      .replace(/-0(\d{3})"/g, `-${"0123456789abcdefghjkmnpqrstvwxyz"[i]}$1"`).replaceAll('status: "active"', 'status: "done"')]);
  const run = check(makeRepo(Object.fromEntries(files)));
  assert.equal(run.status, 1, run.stderr);
  const found = new Set(violations(run).map((v) => v.rule));
  assert.deepEqual(reqs.filter((req) => !found.has(req)), [], "rules in rules/ that check did not report");
});

test("two violations of the same rule exit 1 with one JSON line each and a final summary", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(
      GOAL, REQ, GROUP,
      `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-zzzz", statement: "s", verify: "manual"}`,
      `nodes: "REQ-0003": {kind: "Req", goal: "GOAL-yyyy", statement: "s", verify: "manual"}`,
    ),
  });
  const run = check(repo);
  assert.equal(run.status, 1, run.stderr);
  const vs = violations(run);
  assert.equal(vs.length, 2);
  assert.deepEqual(vs.map((v) => v.id).sort(), ["REQ-0002", "REQ-0003"]);
  for (const v of vs) {
    assert.equal(v.rule, "REQ-nwaz");
    assert.equal(v.verdict, "violation");
    for (const key of ["message", "fix"] as const) {
      assert.equal(typeof v[key], "string", key);
      assert.notEqual(v[key], "", key);
    }
  }
  assertSummary(run, vs.length);
});
