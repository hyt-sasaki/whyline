// REQ-cq9n：要件か仕様を、どの決定も depends_on で指していなければ違反になる。
// 例は fixtures/REQ-cq9n/ にある。pass.cue に違反がないことは fixtures/rules.test.ts も確かめる（REQ-wfs3）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { reported } from "../test-support/run.ts";

const NO_DECISION = "REQ-0001";
const ONLY_ITS_REQ_HAS_A_DECISION = "SPEC-0002";
const ONLY_A_SUPERSEDED_DECISION = "REQ-0003";

test("決定のない要件、要件だけに決定がある仕様、置き換え済みの決定しかない要件は違反になる", () => {
  assert.deepEqual(reported("REQ-cq9n", "fail"), [NO_DECISION, ONLY_A_SUPERSEDED_DECISION, ONLY_ITS_REQ_HAS_A_DECISION]);
});
