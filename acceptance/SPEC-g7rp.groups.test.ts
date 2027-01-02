// SPEC-g7rp：whyline query groups は、グループの題名と、入っている要件と仕様を、1 行に 1 件で出す。
// 防ぐ失敗：出力にグループがないと、使う側が分け方と並び順のために定義ファイルを直接読む。
import assert from "node:assert/strict";
import { test } from "node:test";
import { ledger, makeRepo } from "../test-support/run.ts";
import { query } from "./query.ts";

const group = (id: string, title: string, reqs: string[]) => `nodes: "${id}": ${JSON.stringify({ kind: "Group", title, reqs })}`;

test("グループを、ファイル名の順、書いた順に、3 つの項目だけで 1 行に 1 件ずつ出し、中身のないグループも省かない", () => {
  const repo = makeRepo({
    // ID の順に並べ替えないことを見るため、逆の順に書く。
    "ledger/b.cue": ledger(group("GROUP-0002", "返品", []), group("GROUP-0001", "棚卸し", ["REQ-0001"])),
    "ledger/a.cue": ledger(
      group("GROUP-0004", "在庫", ["SPEC-0001", "REQ-0002", "REQ-0001"]),
      group("GROUP-0003", "商品", ["REQ-0002"]),
      'nodes: "GOAL-0001": {kind: "Goal", title: "t", status: "active", metric: "m", budget: "b"}',
      'nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}',
      'nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}',
      'nodes: "SPEC-0001": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "manual"}',
    ),
  });

  const run = query(repo, "groups");

  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.lines.map((line) => JSON.parse(line) as unknown), [
    { id: "GROUP-0004", title: "在庫", reqs: ["SPEC-0001", "REQ-0002", "REQ-0001"] },
    { id: "GROUP-0003", title: "商品", reqs: ["REQ-0002"] },
    { id: "GROUP-0002", title: "返品", reqs: [] },
    { id: "GROUP-0001", title: "棚卸し", reqs: ["REQ-0001"] },
  ]);
});
