// REQ-x7kd：編集のあとのフックが、2 秒以内に答えられる軽さを保つ。
// 防ぐ失敗：whyline check に重い処理が入り、編集のたびに待たされるか、時間切れで違反が届かなくなる。
// フックは、中でもう 1 つプロセスを動かして調べ、時間がかかりすぎると打ち切る。打ち切られると使った時間を測れないので、
// 同じコマンドに、そのプロセスと同じ引数を付けて、調べる所を打ち切りなしで動かす。外側の起動の分は入らない。
// 経過時間は、同じ機械で動くほかの処理で 4〜6 倍に伸びるので、ここでは CPU 時間を見る。
// 計算をせずに待つ時間（ロック、ディスク、通信）は CPU 時間に入らない。打ち切られない長さの待ちが増えたことには、
// 週次の点検の経過時間（edit-hook-time.ts）で気づく。
import assert from "node:assert/strict";
import { test } from "node:test";
import { changedKit, editHooks, runHook } from "./edit-hook.ts";
import { ONLY_HERE } from "../src/kernel/edit-hook.ts";
import { fitness } from "./fitness.ts";

test("main から 1 ファイルを変えたブランチで編集すると、フックは CPU 時間の上限までに答える", (t) => {
  const kit = changedKit();
  const hooks = editHooks();
  assert.notEqual(hooks.length, 0, "編集のあとのフックがない");
  const least = hooks.map(({ command, tool }) => {
    const inner = command.replace(/\bedit-feedback\.ts\b/, `$& ${ONLY_HERE} 10000`);
    assert.notEqual(inner, command, command);
    return Math.min(...[1, 2, 3].map(() => {
      const { cpuMs, ...answer } = runHook(kit, inner, tool, "ledger/broken.cue");
      assert.deepEqual(answer, { status: 0, stdout: "", stderr: "" }, tool);
      return cpuMs;
    }));
  });
  fitness(t, {
    name: "編集のあとのフック 1 回の CPU 時間",
    for: "REQ-x7kd",
    kind: "上限",
    measured: {
      env: "push 前の全検査と、PR の CI",
      when: "受け入れテストのたび。ほかのテストと同時に動いてよい",
      state: "main から 1 ファイルを変えてコミットしたブランチ。3 回のうち、いちばん小さい値",
    },
    whenExceeded: "フックが起動するプロセスを数え、増えたものを減らしてください。上限を上げないでください。",
    retireWhen: "編集後フックを配らなくなったとき、またはエージェントの側で同じ検査が動くようになったとき",
    value: Math.max(...least),
    limit: 2500,
    unit: "ミリ秒",
  });
});
