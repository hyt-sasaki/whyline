import assert from "node:assert/strict";
import { test } from "node:test";
import { weeklyEditHook } from "./weekly-edit-hook.ts";

const measured = (value: number) => () => `[edit-hook:time] ${JSON.stringify({ value, limit: 1800, whenExceeded: "フックを速くする作業を Issue にする" })}\n`;

test("フックの時間が上限を超えた週だけ、測った値と次にすることを要約に出す", () => {
  const within = weeklyEditHook(measured(1800));
  assert.deepEqual(within.summary, []);
  assert.match(within.details, /1800 ms、上限は 1800 ms です（CPU \d+ コア）/);

  const over = weeklyEditHook(measured(1801));
  assert.match(over.summary.join(), /1801 ms、上限は 1800 ms.*Issue にする$/);
  assert.ok(over.details.endsWith(over.summary[0]));
});

test("フックの時間を測れなかった週は、点検を続けて、未集計と理由を出す", () => {
  const stopped = weeklyEditHook(() => { throw new Error("終了コード 1"); });
  assert.deepEqual(stopped.summary, ["未集計　編集のあとのフックの時間"]);
  assert.match(stopped.details, /終了コード 1/);
  assert.match(weeklyEditHook(() => "").details, /測った値がありません/);
});
