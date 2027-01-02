// REQ-x7kd：編集のあとのフックが、2 秒以内に答えられる軽さを保つ。
// 防ぐ失敗：whyline check に重い処理が入り、編集のたびに待たされるか、時間切れで違反が届かなくなる。
// フックは、中でもう 1 つプロセスを動かして調べ、時間がかかりすぎると打ち切る。打ち切られると使った時間を測れないので、
// 同じコマンドに、そのプロセスと同じ引数を付けて、調べる所を打ち切りなしで動かす。外側の起動の分は入らない。
// 経過時間は、同じ機械で動くほかの処理で 4〜6 倍に伸びるので、ここでは CPU 時間を見る。CPU 時間も、機械の速さと混み具合で
// 2 倍近く変わるので、whyline のコードを使わない基準の処理を同じ場所で動かし、その何倍かを見る（DEC-h4wm）。
// 手元と CI の 7 台で、空いているときも混んでいるときも 1.7〜2.4 倍、検査を 2 回動かすように壊すと 3.2〜4.4 倍だった。
// 計算をせずに待つ時間（ロック、ディスク、通信）は CPU 時間に入らない。打ち切られない長さの待ちが増えたことには、
// 週次の点検の経過時間（edit-hook-time.ts）で気づく。
import assert from "node:assert/strict";
import { test } from "node:test";
import { changedKit, editHooks, runHook } from "./edit-hook.ts";
import { ONLY_HERE } from "../src/kernel/edit-hook.ts";
import { fitness } from "./fitness.ts";
import { spawnTimed } from "../test-support/cpu-time.ts";

/** フックの時間の多くは、CUE で ledger/ を読むことと、Node.js の起動に使われる。その 2 つを、混ざる割合が近くなる回数だけ動かす。 */
const BASELINE = "for i in 1 2 3 4 5; do cue export ./ledger -e nodes >/dev/null && node -e 0 && node -e 0 || exit 1; done";
/** 1 回目は、コンパイルの結果が残っていない分だけ遅い。 */
const least = (cpuMs: () => number) => Math.min(cpuMs(), cpuMs());

test("main から 1 ファイルを変えたブランチで編集すると、フックは、基準の処理の 3 倍までの CPU 時間で答える", (t) => {
  const kit = changedKit(t);
  const hooks = editHooks();
  assert.notEqual(hooks.length, 0, "編集のあとのフックがない");
  const hookMs = Math.max(...hooks.map(({ command, tool }) => {
    const inner = command.replace(/\bedit-feedback\.ts\b/, `$& ${ONLY_HERE} 10000`);
    assert.notEqual(inner, command, command);
    return least(() => {
      const { cpuMs, ...answer } = runHook(kit, inner, tool, "ledger/broken.cue");
      assert.deepEqual(answer, { status: 0, stdout: "", stderr: "" }, tool);
      return cpuMs;
    });
  }));
  const baselineMs = least(() => {
    const { cpuMs, status, stderr } = spawnTimed(["sh", "-c", BASELINE], { cwd: kit });
    assert.equal(status, 0, stderr);
    return cpuMs;
  });
  t.diagnostic(JSON.stringify({ hookMs, baselineMs }));
  fitness(t, {
    name: "編集のあとのフック 1 回の CPU 時間（基準の処理との比）",
    for: "REQ-x7kd",
    kind: "上限",
    measured: {
      env: "push 前の全検査と、PR の CI",
      when: "受け入れテストのたび。ほかのテストと同時に動いてよい",
      state: "main から 1 ファイルを変えてコミットしたブランチ。フックも基準の処理も、2 回のうち小さい値",
    },
    whenExceeded: "フックが起動するプロセスを数え、増えたものを減らしてください。上限は上げないでください。cue か Node.js のバージョンを上げた PR なら、変更の前後で測り直し、上限を決め直してください。",
    retireWhen: "編集後フックを配らなくなったとき、またはエージェントの側で同じ検査が動くようになったとき",
    value: Number((hookMs / baselineMs).toFixed(2)),
    limit: 3,
    unit: "倍",
  });
});
