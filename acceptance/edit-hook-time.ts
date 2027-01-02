// REQ-x7kd：編集のあとのフックが答えるまでの経過時間を測り、JSON 1 行で出す。
// 経過時間は、同じ機械で動くほかの処理で 4〜6 倍に伸びる。落とさずに週次の点検で報告し、全検査が終わってから単独で動かす。
// FEEDBACK_MS を過ぎるとフックが自分で打ち切るので、打ち切られた回も、かかった時間をそのまま数えて上限超えにする。
// push のときは、REQ-x7kd.edit-hook-cpu.test.ts が CPU 時間を見る。
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { LATE } from "../src/external/agent-hook.ts";
import { FEEDBACK_MS } from "../src/kernel/edit-hook.ts";
import { changedKit, editHooks, runHook } from "./edit-hook.ts";
import { fitness } from "./fitness.ts";

const kit = changedKit();
const medians = editHooks().map(({ command, tool }) => [1, 2, 3].map(() => {
  const started = performance.now();
  const { stdout, stderr } = runHook(kit, command, tool, "ledger/broken.cue");
  const ms = performance.now() - started;
  assert.ok(stdout + stderr === "" || stderr.includes(LATE), stdout + stderr);
  return ms;
}).sort((a, b) => a - b)[1]);

fitness({ diagnostic: line => console.log(line) }, {
  name: "編集のあとのフックが答えるまでの経過時間",
  for: "REQ-x7kd",
  kind: "推移",
  measured: {
    env: "週次の点検を動かす機械",
    when: "週に 1 回。全検査のあとに単独で",
    state: "main から 1 ファイルを変えてコミットしたブランチ。3 回の中央値",
  },
  whenExceeded: "フックを速くする作業を Issue にしてください。",
  retireWhen: "編集後フックを配らなくなったとき、またはエージェントの側で同じ検査が動くようになったとき",
  value: Math.round(Math.max(...medians)),
  limit: FEEDBACK_MS,
  unit: "ミリ秒",
});
