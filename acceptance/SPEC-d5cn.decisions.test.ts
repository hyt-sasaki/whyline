// SPEC-d5cn：whyline query decisions は、決定の題名と状態と理由と、関係する ID を、1 行に 1 件で出す。
// 防ぐ失敗：出力に決定がないと、使う側が理由を見せるために定義ファイルを直接読む。
import assert from "node:assert/strict";
import { test } from "node:test";
import { ledger, makeRepo } from "../test-support/run.ts";
import { query } from "./query.ts";

const decision = (id: string, title: string, status: string, fields: object = {}) =>
  `nodes: "${id}": ${JSON.stringify({ kind: "Decision", title, status, reversibility: "easy", why: `${title}理由`, ...fields })}`;

test("決定を ID の順に、5 つの項目だけで 1 行に 1 件ずつ出し、置き換えた決定も、要件につながらない決定も省かない", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(
      // ID の順に並ぶことを見るため、逆の順に書く。
      decision("DEC-0003", "日ごとに数える", "agreed", {
        depends_on: ["REQ-0001", "GOAL-0001", "DEC-0002", "SPEC-0001"], supersedes: ["DEC-0001"], revisit_if: "店が増えたとき",
      }),
      decision("DEC-0002", "店ごとに分ける", "provisional"),
      decision("DEC-0001", "1 時間ごとに数える", "superseded", { depends_on: ["REQ-0001"] }),
      'nodes: "GOAL-0001": {kind: "Goal", title: "t", status: "active", metric: "m", budget: "b"}',
      'nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}',
      'nodes: "SPEC-0001": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "manual"}',
    ),
  });

  const run = query(repo, "decisions");

  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.lines.map((line) => JSON.parse(line) as unknown), [
    { id: "DEC-0001", title: "1 時間ごとに数える", status: "superseded", why: "1 時間ごとに数える理由", depends_on: ["REQ-0001"] },
    { id: "DEC-0002", title: "店ごとに分ける", status: "provisional", why: "店ごとに分ける理由", depends_on: [] },
    { id: "DEC-0003", title: "日ごとに数える", status: "agreed", why: "日ごとに数える理由", depends_on: ["REQ-0001", "GOAL-0001", "DEC-0002", "SPEC-0001"] },
  ]);
});
