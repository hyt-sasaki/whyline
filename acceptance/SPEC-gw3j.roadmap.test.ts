import assert from "node:assert/strict";
import { test } from "node:test";
import { ledger, makeRepo, pendingMarker } from "../test-support/run.ts";
import { query } from "./query.ts";

const goal = (id: string, status: string, extra = "") =>
  `nodes: "${id}": {kind: "Goal", title: "g", status: "${status}", metric: "m", budget: "b"${extra}}`;
const req = (id: string, goalId: string, verify = "test") =>
  `nodes: "${id}": {kind: "Req", goal: "${goalId}", statement: "s", verify: "${verify}"}`;
const dec = (id: string, extra = "") =>
  `nodes: "${id}": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"${extra}}`;
const planned = (id: string, after: string) => goal(id, "planned", `, after: ["${after}"], entry: "e"`);

/**
 * GOAL-0001（active）：完了条件の REQ がすべて通っている。
 * GOAL-0002（active）：完了条件の REQ-0003 に実装待ちの印がある。
 * GOAL-0003（active）：完了条件の manual の REQ-0005 が confirmed にない。
 * GOAL-0004（active）：完了条件の欄がない。
 * GOAL-0005（planned）：先行の GOAL-0006 が done。GOAL-0007（planned）：先行の GOAL-0001 が active。
 * DEC-000a は見直し条件を持ち、DEC-000b は持たない。DEC-000c は見直し条件を持つが、DEC-000a に置き換えられている。
 */
const repo = makeRepo({
  "ledger/goals.cue": ledger(
    goal("GOAL-0001", "active", `, done_when: ["REQ-0001", "REQ-0002"], confirmed: ["REQ-0002"]`),
    goal("GOAL-0002", "active", `, done_when: ["REQ-0003"]`),
    goal("GOAL-0003", "active", `, done_when: ["REQ-0004", "REQ-0005"]`),
    goal("GOAL-0004", "active"),
    planned("GOAL-0005", "GOAL-0006"),
    goal("GOAL-0006", "done"),
    planned("GOAL-0007", "GOAL-0001"),
  ),
  "ledger/specs.cue": ledger(
    req("REQ-0001", "GOAL-0001"), req("REQ-0002", "GOAL-0001", "manual"), req("REQ-0003", "GOAL-0002"),
    req("REQ-0004", "GOAL-0003"), req("REQ-0005", "GOAL-0003", "manual"),
  ),
  "ledger/decisions.cue": ledger(
    dec("DEC-000a", `, revisit_if: "条件", supersedes: ["DEC-000c"]`), dec("DEC-000b"),
    dec("DEC-000c", `, revisit_if: "条件"`).replace("agreed", "superseded"),
  ),
  "ledger/pending/REQ-0003.cue": pendingMarker("REQ-0003"),
});

test("query roadmap は、完了条件を満たした GOAL、着手できる GOAL、見直し条件を持ち置き換えられていない決定を、この順に 1 行 1 件で出す", () => {
  const result = query(repo, "roadmap");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.lines.map((l) => JSON.parse(l) as unknown), [
    { next: "finish", id: "GOAL-0001" },
    { next: "start", id: "GOAL-0005" },
    { next: "revisit", id: "DEC-000a" },
  ]);
});
