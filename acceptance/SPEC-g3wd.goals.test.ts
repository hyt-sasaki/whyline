// SPEC-g3wd：whyline query goals は、目的の題名と状態と、先に終える目的を、1 行に 1 件で出す。
// 防ぐ失敗：出力に目的がないと、使う側が題名と順番のために定義ファイルを直接読む。
import assert from "node:assert/strict";
import { test } from "node:test";
import { ledger, makeRepo } from "../test-support/run.ts";
import { query } from "./query.ts";

const goal = (id: string, title: string, status: string, fields: object = {}) =>
  `nodes: "${id}": ${JSON.stringify({ kind: "Goal", title, status, metric: "m", budget: "b", ...fields })}`;

test("目的を ID の順に、4 つの項目だけで 1 行に 1 件ずつ出し、要件のない目的とやめた目的も省かない", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(
      // ID の順に並ぶことを見るため、逆の順に書く。
      goal("GOAL-0004", "棚卸しを自動にする", "dropped"),
      goal("GOAL-0003", "店を増やす", "planned", { after: ["GOAL-0002", "GOAL-0001"], entry: "e" }),
      goal("GOAL-0002", "在庫が分かる", "active", { after: ["GOAL-0001"], need: "電話で聞かれて困る", due: "2027-01-31" }),
      goal("GOAL-0001", "商品を登録できる", "done"),
      // ほかの 3 つの目的には、要件がない。
      'nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "manual"}',
    ),
  });

  const run = query(repo, "goals");

  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.lines.map((line) => JSON.parse(line) as unknown), [
    { id: "GOAL-0001", title: "商品を登録できる", status: "done", after: [] },
    { id: "GOAL-0002", title: "在庫が分かる", status: "active", after: ["GOAL-0001"] },
    { id: "GOAL-0003", title: "店を増やす", status: "planned", after: ["GOAL-0002", "GOAL-0001"] },
    { id: "GOAL-0004", title: "棚卸しを自動にする", status: "dropped", after: [] },
  ]);
});
