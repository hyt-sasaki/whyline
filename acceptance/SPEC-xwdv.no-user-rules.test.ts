// SPEC-xwdv: a requirement is verified by a test or by a person, never by a rule, and rules in the user's rules/ are not read.
// One test on purpose: while SPEC-xwdv is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, assertClean, check, ledger, makeRepo, violations } from "./run.ts";

const requirement = (verify: string) => `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "${verify}"}`;

test("確認の方法に rule は選べず、利用者の rules/ は読まない", () => {
  const found = violations(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, requirement("rule")) })));
  assert.ok(found.some(({ rule, id, fix }) => rule === "REQ-gcs4" && id === "REQ-0002" && /verify.*test.*manual/.test(fix)), JSON.stringify(found));

  // A rule file does not stand in for the test, and neither its name nor its content matters.
  const rule = "読めない\n";
  const untested = violations(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, requirement("test")), "rules/REQ-0002.x.rq": rule })));
  assert.deepEqual(untested.map(({ rule, id }) => [rule, id]), [["REQ-f8py", "REQ-0002"]]);
  assertClean(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP), "rules/REQ-zzzz.x.rq": rule })));
});
