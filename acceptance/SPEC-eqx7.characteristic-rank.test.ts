// SPEC-eqx7: top characteristics with the same rank are violations.
// The examples are fixtures/SPEC-eqx7/, where fixtures/rules.test.ts also checks that pass.cue has no violation (REQ-wfs3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

test("最優先の特性どうしの順位が重なると、重なった特性だけを違反にする", () => {
  assert.deepEqual(reported("SPEC-eqx7", "fail"), ["CHAR-0001", "CHAR-0002"]);
});
