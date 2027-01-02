// SPEC-n3kx: a provisional decision must say when to revisit it.
// The examples are fixtures/SPEC-n3kx/, where fixtures/rules.test.ts also checks that pass.cue has no violation (REQ-wfs3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

test("仮の決定に見直す条件がないか、空か空白だけなら違反にする", () => {
  assert.deepEqual(reported("SPEC-n3kx", "fail"), ["DEC-0001", "DEC-0002", "DEC-0003"]);
});
