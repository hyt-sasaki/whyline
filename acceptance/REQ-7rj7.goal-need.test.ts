import assert from "node:assert/strict";
import { test } from "node:test";
import { assertClean, check, ledger, makeRepo, violations } from "../test-support/run.ts";

const run = (fields: string) => check(makeRepo({
  "ledger/goals.cue": ledger(`nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"${fields}}`),
}));

test("GOAL に、誰が何に困り何を得たいかを need に書ける。省いても違反にしない", () => {
  assertClean(run(', need: "店員が、在庫の数を電話で聞かれて困る。店にいなくても数を知りたい。"'));
  assertClean(run(""));
});

test("need に文でない値を書くと、形の違反になる", () => {
  const result = run(", need: 1");
  assert.equal(result.status, 1, result.stderr);
  assert.ok(violations(result).some(({ rule, id }) => rule === "REQ-gcs4" && id === "GOAL-0001"), result.lines.join("\n"));
});
