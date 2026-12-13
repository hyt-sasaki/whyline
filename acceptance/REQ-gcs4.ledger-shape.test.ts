// REQ-gcs4: an undefined field, a wrong type, or an ID out of format in the ledger is a violation.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, SPEC, check, ledger, makeRepo, violations } from "./run.ts";

const cases: Record<string, string[]> = {
  "an undefined field": [
    GOAL,
    `nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule", owner: "x"}`,
    SPEC,
  ],
  "a wrong type": [GOAL, `nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: 1, verify: "rule"}`, SPEC],
  "an ID out of format": [
    GOAL,
    REQ,
    // "i" is not in the ID alphabet.
    `nodes: "REQ-000i": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule"}`,
    SPEC,
  ],
};

for (const [name, lines] of Object.entries(cases)) {
  test(`${name} is reported as a violation`, () => {
    const run = check(makeRepo({ "ledger/ledger.cue": ledger(...lines) }));
    assert.equal(run.status, 1, run.stderr);
    assert.ok(violations(run).length >= 1);
  });
}

test("the same ledger without the mistake passes", () => {
  const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, SPEC) }));
  assert.equal(run.status, 0, run.stderr);
});
