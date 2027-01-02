// SPEC-7hcx: a done GOAL that does not meet its completion conditions is a violation.
// The examples are fixtures/SPEC-7hcx/, where fixtures/rules.test.ts also checks that pass.cue has no violation (REQ-wfs3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

test("完了条件を満たさない目標を done にすると違反にする", () => {
  assert.deepEqual(reported("SPEC-7hcx", "fail"), ["GOAL-0001", "GOAL-0002", "GOAL-0003", "GOAL-0004", "GOAL-0005"]);
});
