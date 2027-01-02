// REQ-f8py: a requirement or specification verified by a test needs a test file.
// The examples are fixtures/REQ-f8py/, where fixtures/rules.test.ts also checks that pass.cue has no violation (REQ-wfs3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

test("受け入れテストがない要件と仕様を違反にする", () => {
  assert.deepEqual(reported("REQ-f8py", "fail"), ["REQ-0001", "REQ-0002", "SPEC-0001"]);
});
