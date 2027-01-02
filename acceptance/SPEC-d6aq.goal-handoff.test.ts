// SPEC-d6aq: with no active GOAL, a GOAL that can start needs a decision to postpone it.
// The examples are fixtures/SPEC-d6aq/, where fixtures/rules.test.ts also checks that pass.cue has no violation (REQ-wfs3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

test("進めている目標がないとき、始められる目標を放っておくと違反にする", () => {
  assert.deepEqual(reported("SPEC-d6aq", "fail"), ["GOAL-0003", "GOAL-0006"]);
  assert.deepEqual(reported("SPEC-d6aq", "active"), []);
});
