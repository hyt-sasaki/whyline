// SPEC-2r3z：REQ-cq9n の違反は、決定が指していない要件か仕様ごとに 1 件で、その ID と直し方を示す。
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, check, ledger, makeRepo, violations } from "../test-support/run.ts";

const SEARCH = `nodes: "REQ-1111": {kind: "Req", goal: "GOAL-0001", statement: "名前で探せる", verify: "manual"}`;
const ORDER = `nodes: "SPEC-2222": {kind: "Spec", goal: "GOAL-0001", statement: "新しい順に並べる", verify: "manual", serves: ["REQ-1111"]}`;

test("決定のない要件と仕様は、それぞれ 1 件の違反になり、足す理由を決定に書いて depends_on で指すよう案内する", () => {
  // GIVEN 要件 REQ-1111 と仕様 SPEC-2222 があり、決定が 1 件もない
  // WHEN 検査する
  const found = violations(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, SEARCH, ORDER) })));

  // THEN 要件と仕様のそれぞれに、REQ-cq9n の違反が 1 件ずつ出る
  assert.deepEqual(found.map(({ rule, id }) => [rule, id]), [["REQ-cq9n", "REQ-1111"], ["REQ-cq9n", "SPEC-2222"]]);
  // THEN 直し方は、理由を決定に書き、depends_on でその ID を指すよう案内する
  for (const { id, fix } of found) assert.match(fix, new RegExp(`理由.*決定.*depends_on.*${id}`));
});
