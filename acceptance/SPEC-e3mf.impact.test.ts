import assert from "node:assert/strict";
import { test } from "node:test";
import { impactRepo, query, reqs } from "./query.ts";
import { ledger, makeRepo } from "../test-support/run.ts";

const repo = impactRepo();

for (const [from, expected, why] of [
  ["GOAL-0001", ["REQ-0001", "REQ-0002", "REQ-0004"], "その GOAL の REQ と、after でその後に来る GOAL の REQ"],
  ["GROUP-0001", ["REQ-0004"], "その GROUP の reqs に並ぶ REQ"],
  ["REQ-0003", ["REQ-0003"], "その REQ 自身"],
  ["DEC-000a", ["REQ-0001", "REQ-0003"], "deferred_by でその DEC を指す GOAL の REQ と、depends_on でその DEC を参照する決定から辿った REQ"],
  ["DEC-000b", [], "ほかから参照されない決定は、影響を受ける REQ がない"],
] as const) {
  test(`query impact ${from} で出す REQ：${why}`, () => {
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

// One step is not enough to tell "after" and "depends_on" from their closures, and a decision can also name a GOAL or a GROUP.
test("query impact：2 段先の GOAL と決定、決定が頼る GOAL と GROUP の REQ も出す", () => {
  const goal = (id: string, after?: string) => `nodes: "${id}": {kind: "Goal", title: "g", metric: "m", budget: "b", ` +
    (after ? `status: "planned", after: ["${after}"], entry: "e"}` : `status: "active"}`);
  const req = (id: string, goal: string) => `nodes: "${id}": {kind: "Req", goal: "${goal}", statement: "s", verify: "manual"}`;
  const dec = (id: string, deps: string) =>
    `nodes: "${id}": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: [${deps}]}`;
  const repo = makeRepo({
    "ledger/goals.cue": ledger(goal("GOAL-0001"), goal("GOAL-0002", "GOAL-0001"), goal("GOAL-0003", "GOAL-0002"), goal("GOAL-0004")),
    "ledger/specs.cue": ledger(
      req("REQ-0001", "GOAL-0001"), req("REQ-0002", "GOAL-0002"), req("REQ-0003", "GOAL-0003"),
      req("REQ-0004", "GOAL-0004"), req("REQ-0005", "GOAL-0004"),
      `nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0004"]}`,
    ),
    "ledger/decisions.cue": ledger(
      `nodes: "DEC-000a": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"}`,
      dec("DEC-000b", `"DEC-000a", "GROUP-0001"`),
      dec("DEC-000c", `"DEC-000b", "GOAL-0003"`),
    ),
  });
  for (const [from, expected] of [
    ["GOAL-0001", ["REQ-0001", "REQ-0002", "REQ-0003"]],
    ["DEC-000a", ["REQ-0003", "REQ-0004"]],
  ] as const) {
    const result = query(repo, "impact", from);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(reqs(result), expected, from);
  }
});
