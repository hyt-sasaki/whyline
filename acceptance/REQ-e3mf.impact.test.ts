import assert from "node:assert/strict";
import { test } from "node:test";
import { impactRepo, query, reqs } from "./query.ts";
import { ledger, makeRepo } from "./run.ts";

const repo = impactRepo();

for (const [from, expected, why] of [
  ["GOAL-0001", ["REQ-0001", "REQ-0002", "REQ-0004"], "その GOAL の REQ と、after でその後に来る GOAL の REQ"],
  ["GROUP-0001", ["REQ-0004"], "その GROUP の reqs に並ぶ REQ"],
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

// Reading of "depends_on でその DEC を参照するものから辿った REQ": start only from decisions that depend
// on the origin (directly or through other decisions), and take their own depends_on. A REQ that is reached
// only through a decision that does not depend on the origin is not affected.
test("query impact DEC：起点を参照しない決定を経由した REQ は出さない", () => {
  const dec = (id: string, deps: string) =>
    `nodes: "${id}": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: [${deps}]}`;
  const repo = makeRepo({
    "ledger/goals.cue": ledger(`nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}`),
    "ledger/specs.cue": ledger(
      `nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}`,
      `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}`,
    ),
    "ledger/decisions.cue": ledger(
      `nodes: "DEC-000a": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"}`,
      dec("DEC-000b", `"DEC-000a", "DEC-000c", "REQ-0001"`),
      dec("DEC-000c", `"REQ-0002"`),
    ),
  });
  const result = query(repo, "impact", "DEC-000a");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(reqs(result), ["REQ-0001"], result.lines.join("\n"));
});
