// SPEC-ed56: a replaced decision must be marked on both sides, and must not also be in depends_on.
// The examples are fixtures/SPEC-ed56/, where fixtures/rules.test.ts also checks that pass.cue has no violation (REQ-wfs3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

test("決定の置き換えを片方にしか書かないか、depends_on でも指すと違反にする", () => {
  assert.deepEqual(reported("SPEC-ed56", "fail"), ["DEC-0002", "DEC-0003", "DEC-0005"]);
});
