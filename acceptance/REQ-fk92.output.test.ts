// REQ-fk92: one violation is one JSON line (rule, verdict, id, message, fix).
// Exit code 0 = none found, 1 = violations, 2 = cannot evaluate.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, SPEC, check, ledger, makeRepo, violations } from "./run.ts";

test("a clean ledger exits 0 with only the summary line", () => {
  const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, SPEC) }));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.lines.length, 1, "summary line only");
});

test("a rule violation exits 1 and is one JSON line with the five fields", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, `nodes: "SPEC-0001": {kind: "Spec", title: "s", reqs: []}`),
    "ledger/tasks/TASK-0001.cue": ledger(`nodes: "TASK-0001": {kind: "Task", spec: "SPEC-0001"}`),
  });
  const run = check(repo);
  assert.equal(run.status, 1, run.stderr);
  const vs = violations(run);
  assert.equal(vs.length, 1);
  for (const key of ["rule", "verdict", "id", "message", "fix"] as const) {
    assert.equal(typeof vs[0][key], "string", key);
    assert.notEqual(vs[0][key], "", key);
  }
  assert.equal(vs[0].id, "TASK-0001");
});

test("cannot evaluate exits 2", () => {
  const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, SPEC) }, { git: false }));
  assert.equal(run.status, 2, run.stderr);
});
