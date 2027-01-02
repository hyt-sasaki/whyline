// SPEC-7dhv：whyline guard は、判定できない編集を止めない。その代わり、判定できない理由を毎回エージェントに知らせる。
// 終了コード 1 と標準エラーはエージェントに届かない。知らせないと、エージェントが項目の名前を変えただけで、
// 誰も気づかないうちに guard が働かなくなる。
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { hookAnswer } from "../dev/modules/external/agent-hooks.ts";
import { GOAL, KIT, REQ, GROUP, ledger, makeRepo, pathWithoutCue } from "../test-support/run.ts";

// 状態を変えない場面は、このブランチを使い回す。
const branch = implementationBranch();

test("エージェントが送る形を変えて、どのファイルの編集か読み取れないときは、止めずに理由を知らせる", async (t) => {
  const path = join(branch.dir, "rules/a.rq");

  for (const [name, input] of Object.entries({
    "Edit の file_path の名前が変わった": call("Edit", { path }),
    "NotebookEdit の notebook_path の名前が変わった": call("NotebookEdit", { path }),
    "apply_patch の command の名前が変わった": call("apply_patch", { patch: "*** Begin Patch" }),
    "Bash の command の名前が変わった": call("Bash", { script: "ls" }),
    "パッチの形が変わった": call("apply_patch", { command: "--- a/rules/a.rq\n+++ b/rules/a.rq" }),
    "tool_input がない": call("Write", undefined),
    "相対パスなのに cwd がない": { ...call("Edit", { file_path: "rules/a.rq" }), cwd: undefined },
  })) {
    await t.test(name, () => { assertTold(branch.guard(input)); });
  }
});

test("定義ファイルを読めないときは、編集のたびに理由を知らせる", () => {
  // GIVEN 定義ファイルを読める、実装側のブランチ
  const broken = implementationBranch();
  const opposite = broken.edit("rules/a.rq");
  // THEN 検査側の編集は止まる
  assert.equal(hookAnswer(broken.guard(opposite).stdout).hookSpecificOutput.permissionDecision, "deny");

  // WHEN 定義ファイルを読む cue がない
  const withoutCue = { PATH: pathWithoutCue() };
  // THEN 止めずに、毎回理由を知らせる
  assertTold(broken.guard(opposite, withoutCue));
  assertTold(broken.guard(opposite, withoutCue)); // 2 回目も知らせる

  // WHEN 定義ファイルの書き方が壊れている
  writeFileSync(join(broken.dir, "ledger/paths.cue"), "package ledger\npaths: {");
  // THEN 止めずに、直すファイルを理由に書いて知らせる
  assert.match(assertTold(broken.guard(opposite)), /paths\.cue/);
});

test("編集前のフックの呼び出しだと分からなければ、答えを返さず、理由を標準エラーに出す", () => {
  const { tool_name, hook_event_name, ...rest } = call("Edit", {});
  assertTold(branch.guard({ hook_event_name, ...rest })); // tool_name がなくても、編集前のフックだと分かる

  // ほかのフックへの答えと読まれないように、標準出力には何も出さない。
  assertFailed(branch.guard({ tool_name, ...rest }));
  assertFailed(branch.guard("not json"));
  assertFailed(branch.guard("null"));
  assertFailed(branch.guard(""));

  // guard の途中で強制終了されたときも、編集を止める終了コード 2 にはしない。
  const killer = pathWithoutCue();
  writeFileSync(join(killer, "cue"), '#!/bin/sh\nkill -KILL "$PPID"\n', { mode: 0o755 });
  assertFailed(branch.guard(branch.edit("rules/a.rq"), { PATH: [killer, process.env.PATH].join(delimiter) }));
});

test("比べる main がないときは、分類が要る編集だけ理由を知らせ、ほかには何も言わない", () => {
  const alone = implementationBranch();
  alone.git("update-ref", "-d", "refs/remotes/origin/main");
  alone.git("branch", "-qD", "main");

  assertTold(alone.guard(alone.edit("rules/a.rq")));
  assertSilent(alone.guard(alone.edit("docs/a.md"))); // どちらの側でもない
  assertSilent(alone.guard(alone.edit("notes.txt"))); // 分類がない
  assertSilent(alone.guard(alone.edit("../outside.txt")));
});

// ---- 準備と読み取り ----

type Answer = { status: number | null; stdout: string; stderr: string };

const call = (tool_name: string, tool_input: unknown) => ({ session_id: "s", hook_event_name: "PreToolUse", tool_name, tool_input });

/** 実装側（src/）に触ったブランチ。すべて読み取れれば、検査側（rules/）の編集は止まる。 */
function implementationBranch() {
  const dir = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    "ledger/paths.cue": ledger(`paths: "rules/": "check"`, `paths: "src/": "impl"`, `paths: "docs/": "free"`),
    "rules/a.rq": "\n",
    "docs/a.md": "\n",
  });
  const git = (...args: string[]) => { execFileSync("git", args, { cwd: dir }); };
  git("switch", "-qc", "work");
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src/a.ts"), "// changed\n");
  return {
    dir, git,
    edit: (path: string) => call("Edit", { file_path: join(dir, path), old_string: "a", new_string: "b" }),
    /** フックと同じ形で呼ぶ。文字列を渡すと、そのまま標準入力に流す。 */
    guard(input: object | string, env: { PATH?: string } = {}): Answer {
      return spawnSync(process.execPath, [join(KIT, "src/main.ts"), "guard"], {
        cwd: dir, env: { ...process.env, ...env }, encoding: "utf8", timeout: 60_000,
        input: typeof input === "string" ? input : JSON.stringify({ cwd: dir, ...input }),
      });
    },
  };
}

/** 止めずに理由だけを知らせたことを確かめ、その理由を返す。 */
function assertTold({ status, stdout, stderr }: Answer): string {
  assert.equal(status, 0, stderr);
  assert.notEqual(stdout, "", "エージェントに知らせるはず");
  const { additionalContext, ...answer } = hookAnswer(stdout).hookSpecificOutput;
  assert.deepEqual(answer, { hookEventName: "PreToolUse" });
  assert.ok(typeof additionalContext === "string" && additionalContext.trim() !== "", stdout);
  return additionalContext;
}

function assertSilent({ status, stdout, stderr }: Answer): void {
  assert.deepEqual({ status, stdout }, { status: 0, stdout: "" }, stderr);
}

function assertFailed({ status, stdout, stderr }: Answer): void {
  assert.deepEqual({ status, stdout }, { status: 1, stdout: "" }, stderr);
  assert.notEqual(stderr.trim(), "", "理由を標準エラーに出すはず");
}
