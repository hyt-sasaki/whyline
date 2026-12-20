import assert from "node:assert/strict";
import { test } from "node:test";
import { impactRepo, query, reqs } from "./query.ts";

const repo = impactRepo();

for (const [from, expected, why] of [
  ["GOAL-0001", ["REQ-0001", "REQ-0002", "REQ-0004"], "その GOAL の REQ と、after でその後に来る GOAL の REQ"],
  ["SPEC-0001", ["REQ-0004"], "その SPEC の reqs に並ぶ REQ"],
  ["REQ-0003", ["REQ-0003"], "その REQ 自身"],
  ["DEC-000a", ["REQ-0001", "REQ-0003"], "deferred_by でその DEC を指す GOAL の REQ と、depends_on でその DEC を参照する決定から辿った REQ"],
  ["DEC-000b", [], "ほかから参照されない決定は、影響を受ける REQ がない"],
] as const) {
  test(`query impact ${from}：${why}`, () => {
    const result = query(repo, "impact", from);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(reqs(result), expected, result.lines.join("\n"));
  });
}
