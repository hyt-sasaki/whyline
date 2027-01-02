import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, GROUP, KIT, REQ, ledger, makeRepo } from "../../test-support/run.ts";
import { inTime } from "../../test-support/hook-in-time.ts";
import { LATE, afterEditAnswer, runHook } from "../../src/external/agent-hook.ts";
import { FEEDBACK_MS } from "../../src/kernel/edit-hook.ts";

test("編集のあと、別の worktree のファイルなら、そこを調べる。調べられなければ、フックの制限時間の前に理由を知らせる", (t) => {
  const root = makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP) });
  const [broken, emptied] = ["broken", "emptied"].map((name) => `${root}-${name}`);
  const slowBin = mkdtempSync(join(tmpdir(), "whyline-slow-git-"));
  t.after(() => { for (const dir of [broken, emptied, slowBin]) rmSync(dir, { recursive: true, force: true }); });
  for (const dir of [broken, emptied]) execFileSync("git", ["worktree", "add", "-q", "--detach", dir], { cwd: root });
  // 元のフォルダーにも違反がある。別の worktree だけを編集したときは、知らせない。
  // どちらも、1 か所だけで上限の文字数を超える件数にする。
  for (const [dir, id] of [[root, "REQ-zzz0"], [broken, "REQ-zzz1"]]) {
    writeFileSync(join(dir, "ledger/wrong.cue"), ledger(...Array.from({ length: 5 }, (_, i) => `nodes: "${id.slice(0, -2)}${i}${id.at(-1)}": {kind: "Req", goal: 1}`)));
  }
  rmSync(join(emptied, "ledger"), { recursive: true });
  // 検査は git の答えを同期で待つ。その間は、検査のプロセスは自分の時間を計れない。
  writeFileSync(join(slowBin, "git"), `#!/bin/sh
case "$SLOW $1 $2" in *"$PWD;"*" rev-parse --verify") echo $$ >> "$0.pids"; exec sleep 30 ;; esac
PATH=\${PATH#*:} exec git "$@"
`, { mode: 0o755 });

  /** dirs の中のファイルを 1 つのパッチで編集したあとと同じ形で、フックを動かす。 */
  const feedback = (dirs: string[], { slow = [], cwd = root }: { slow?: string[]; cwd?: string } = {}) => {
    const command = ["*** Begin Patch", ...dirs.flatMap((dir) => [`*** Update File: ${dir}/ledger/ledger.cue`, "@@", "-", "+x"]), "*** End Patch"].join("\n");
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(KIT, "src/edit-feedback.ts")], {
      cwd: root, env: { ...process.env, PATH: `${slowBin}:${process.env.PATH}`, SLOW: slow.map((dir) => dir + ";").join("") }, encoding: "utf8", timeout: 20_000,
      input: JSON.stringify({ cwd, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: { command } }),
    });
    return { status, stderr, told: stdout && afterEditAnswer(stdout) };
  };

  /** late が答えに出ないところまで動かし直す。1 か所だけが間に合わなかったことは、エージェントに届く文に出る。 */
  const answered = (late: string, ...args: Parameters<typeof feedback>) => inTime(late, () => {
    const answer = feedback(...args);
    return { answer, stderr: answer.stderr + answer.told };
  }).answer;

  const both = answered(LATE, [root, broken, emptied]);
  assert.deepEqual([both.status, both.stderr], [0, ""]);
  const [there, here] = both.told.split(/(?=whyline check で違反が)/).slice(1);
  assert.ok(both.told.startsWith(`別の worktree（${broken}）の編集：whyline check`), both.told);
  assert.deepEqual([there, here].map((text) => /REQ-zz\d(\d)/.exec(text)?.[1]), ["1", "0"]);
  assert.ok(both.told.length <= 10_000, `${both.told.length} 文字ある`);
  assert.match(both.told, new RegExp(`別の worktree（${RegExp.escape(emptied)}）で判定できません。\n.*ledger/ が見つかりません。`));

  // 作業フォルダーが読めないと、どこを編集したかは分からない。それでも、いまのフォルダーは調べる。
  const unknown = answered(LATE, [root], { cwd: "" });
  assert.deepEqual([unknown.status, unknown.stderr], [0, ""]);
  assert.match(unknown.told, /^whyline check で違反が/);

  const failed = answered(LATE, [emptied]);
  assert.deepEqual([failed.status, failed.told], [1, ""]);
  assert.match(failed.stderr, new RegExp(`^cannot evaluate: 別の worktree（${RegExp.escape(emptied)}）で判定できません。`));

  const { hooks: { PostToolUse: [{ hooks: [{ timeout }] }] } } = JSON.parse(readFileSync(join(KIT, "apm/.apm/hooks/guard.json"), "utf8")) as { hooks: { PostToolUse: [{ hooks: [{ timeout: number }] }] } };
  assert.ok(FEEDBACK_MS < timeout * 1_000, "フックが止められる前に答える");
  for (const [dir, name] of [[broken, `別の worktree（${broken}）`], [root, "いまのフォルダー"]]) {
    const late = feedback([dir], { slow: [dir] });
    assert.deepEqual([late.status, late.told, late.stderr], [1, "", `cannot evaluate: ${name}で判定できません。\nフックの制限時間に間に合いませんでした。\n`]);
  }
  // いまのフォルダーは必ず間に合わない。待たせていない別の worktree が間に合うまで動かし直す。
  const partly = answered(`別の worktree（${broken}）で判定できません。`, [root, broken], { slow: [root] });
  assert.deepEqual([partly.status, partly.stderr], [0, ""]);
  assert.match(partly.told, new RegExp(`^別の worktree（${RegExp.escape(broken)}）の編集：whyline check で違反が[^]*\\n\\nいまのフォルダーで判定できません。\\nフックの制限時間に間に合いませんでした。$`));
  // 打ち切ったあとに、始めた git を残さない。
  const pids = readFileSync(join(slowBin, "git.pids"), "utf8").trim().split("\n");
  const { stdout } = spawnSync("ps", ["-o", "stat=", "-p", pids.join(",")], { encoding: "utf8" });
  assert.doesNotMatch(stdout, /^[^Z\s]/m, "git が動いたまま残っている");
});

test("打ち切る時刻に、フックがもう終わっていれば、その答えを返す", async (t) => {
  const call = { cwd: KIT, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: {} };
  const gone = (code: string) => { throw Object.assign(new Error(`kill ${code}`), { code }); };
  // 終わったプロセスを止めようとしたときの結果は、OS と、Node.js が終わりを受け取ったかどうかで変わる。
  for (const result of ["成功する", "ESRCH", "EPERM"]) {
    const kill = t.mock.method(process, "kill", () => result === "成功する" || gone(result));
    assert.equal(await runHook(KIT, ["-e", "console.log('答え')"], call, { timeout: 1 }), "答え\n", result);
    assert.equal(kill.mock.callCount(), 1, result);
    kill.mock.restore();
  }
});
