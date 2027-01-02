// SPEC-zs6k: an agreed decision that depends on one that is not agreed is a violation.
// The examples are fixtures/SPEC-zs6k/, where fixtures/rules.test.ts also checks that pass.cue has no violation (REQ-wfs3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

test("合意した決定が、合意していない決定に頼ると違反にする", () => {
  assert.deepEqual(reported("SPEC-zs6k", "fail"), ["DEC-0002", "DEC-0003", "DEC-0005"]);
});
