// REQ-mmw4: decisions whose depends_on form a cycle are violations.
// The examples are fixtures/REQ-mmw4/, where fixtures/rules.test.ts also checks that pass.cue has no violation (REQ-wfs3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

test("決定の依存が循環すると、循環の中の決定だけを違反にする", () => {
  assert.deepEqual(reported("REQ-mmw4", "fail"), ["DEC-0001", "DEC-0002", "DEC-0003"]);
});
