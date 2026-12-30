// SPEC-xwdv: the user cannot choose "rule", and rules in the user's own rules/ are not read, so they verify nothing.
// REQ-gcs4's test checks the message for "rule". REQ-nwaz's test checks that the kit's repository still reads its own rules/.
// One test on purpose: while SPEC-xwdv is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, assertClean, check, ledger, makeRepo, violations } from "./run.ts";

const RULE = "PREFIX : <urn:harness:>\nSELECT ?id ?message ?fix WHERE { FILTER(false) }\n";
const FILE = "rules/REQ-0002.shape.rq";
const RULED = `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule"}`;
// The line that only the kit's own ledger has.
const OPENED = `verify_methods: ["test", "manual", "rule"]`;

test("利用者は verify に rule を選べず、rules/ のファイルは名前も中身も読まない", () => {
  const closed = violations(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, RULED), [FILE]: RULE })));
  assert.ok(closed.length > 0 && closed.every(({ rule, id }) => rule === "REQ-gcs4" && id === "REQ-0002"), JSON.stringify(closed));
  // Even a user who copies the kit's line gets a violation: no file in rules/ verifies the requirement.
  for (const body of [RULE, "これは SPARQL ではない\n"]) {
    const found = violations(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, OPENED, RULED), [FILE]: body })));
    assert.deepEqual(found.map(({ rule, id }) => [rule, id]), [["REQ-f8py", "REQ-0002"]]);
    assert.match(found[0]!.fix, /test.*manual/);
  }
  // Neither the name nor the content of a leftover file matters.
  assertClean(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP), "rules/REQ-zzzz.x.rq": "読めない\n" })));
});
