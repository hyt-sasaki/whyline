import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, check, ledger, makeRepo, violations } from "./run.ts";

const planned = (fields: string) =>
  `nodes: "GOAL-0002": {kind: "Goal", title: "次の段階", status: "planned", metric: "m", budget: "b"${fields}}`;
const run = (fields: string) => check(makeRepo({ "ledger/goals.cue": ledger(GOAL, planned(fields)) }));

for (const [name, fields] of [
  ["先行する GOAL がない", ', entry: "入口"'],
  ["先行する GOAL が空", ', after: [], entry: "入口"'],
  ["入口の条件がない", ', after: ["GOAL-0001"]'],
] as const) {
  test(`planned の GOAL は ${name} と形の違反になる`, () => {
    const result = run(fields);
    assert.equal(result.status, 1, result.stderr);
    assert.ok(violations(result).some(({ rule, id }) => rule === "REQ-gcs4" && id === "GOAL-0002"), result.lines.join("\n"));
  });
}

test("planned の GOAL に先行と入口があれば形の検査を通る", () => {
  const result = run(', after: ["GOAL-0001"], entry: "入口"');
  assert.equal(result.status, 0, result.lines.join("\n"));
});
