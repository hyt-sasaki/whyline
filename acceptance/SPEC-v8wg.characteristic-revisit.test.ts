// SPEC-v8wg: a characteristic given up needs a decision that says when to revisit it.
// The examples are fixtures/SPEC-v8wg/, where fixtures/rules.test.ts also checks that pass.cue has no violation (REQ-wfs3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

test("諦めた特性に見直す条件がなければ違反にする", () => {
  assert.deepEqual(reported("SPEC-v8wg", "fail"), ["CHAR-0001", "CHAR-0002", "CHAR-0003", "CHAR-0004"]);
});
