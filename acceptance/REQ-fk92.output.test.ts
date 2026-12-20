// REQ-fk92: one violation is one JSON line (rule, verdict, id, message, fix).
// Exit code 0 = none found, 1 = violations, 2 = cannot evaluate.
// When check exits 2 is up to the REQs that state the conditions (REQ-zdez), and their tests check it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, SPEC, check, ledger, makeRepo, violations } from "./run.ts";

test("a clean ledger exits 0 with only the summary line", () => {
  const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, SPEC) }));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.lines.length, 1, "summary line only");
  const summary = JSON.parse(run.lines[0]);
  assert.deepEqual(Object.keys(summary).sort(), ["rules", "violations"]);
  assert.ok(Number.isInteger(summary.rules));
  assert.equal(summary.violations, 0);
});

test("a rule violation exits 1 and is one JSON line with the five fields", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, SPEC, `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-zzzz", statement: "s", verify: "rule"}`),
  });
  const run = check(repo);
  assert.equal(run.status, 1, run.stderr);
  const vs = violations(run);
  assert.equal(vs.length, 1);
  for (const key of ["rule", "verdict", "id", "message", "fix"] as const) {
    assert.equal(typeof vs[0][key], "string", key);
    assert.notEqual(vs[0][key], "", key);
  }
  assert.equal(vs[0].id, "REQ-0002");
});
