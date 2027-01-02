import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { text } from "node:stream/consumers";

type Edit = { path: string; deletion?: boolean };
// Agents send this JSON, so every value stays unknown until it is checked.
type Hook = { cwd?: unknown; hook_event_name?: unknown; tool_name?: unknown; tool_input?: Record<string, unknown> };

function inputString({ tool_input }: Hook, name: string) {
  const value = tool_input?.[name];
  if (typeof value !== "string") throw new Error(`tool_input.${name} に文字列が必要です。`);
  return value;
}

function edits(call: Hook): Edit[] {
  const { tool_name } = call;
  if (tool_name === "Edit" || tool_name === "Write") return [{ path: inputString(call, "file_path") }];
  if (tool_name === "NotebookEdit") return [{ path: inputString(call, "notebook_path") }];
  if (tool_name !== "apply_patch") return [];

  const lines = inputString(call, "command").trim().split(/\r?\n/);
  const targets: Edit[] = [];
  if (lines[0].trimEnd() !== "*** Begin Patch" || lines.at(-1)?.trimStart() !== "*** End Patch") throw new Error("invalid patch");
  let update = false;
  for (const [i, line] of lines.entries()) {
    // Codex trims headers, but a leading space inside an update marks context, just like + and - mark edits.
    const header = /^\*\*\* (Add|Delete|Update) File: (.+)$/.exec(update ? line.trimEnd() : line.trim());
    if (!header) continue;
    targets.push({ path: header[2], deletion: header[1] === "Delete" });
    update = header[1] === "Update";
    if (update) {
      const move = /^\*\*\* Move to: (.+)$/.exec(lines[i + 1].trimEnd());
      if (move) targets.push({ path: move[1] });
    }
  }
  if (!targets.length) throw new Error("patch has no file paths");
  return targets;
}

function readHook(event: string) {
  const call = JSON.parse(readFileSync(0, "utf8")) as Hook | null;
  if (!call?.hook_event_name) throw new Error("missing hook event or tool name");
  if (call.hook_event_name !== event) throw new Error(`expected ${event}`);
  return call;
}

export const readPreToolUse = () => readHook("PreToolUse");
export const readPostToolUse = () => readHook("PostToolUse");

/** 呼び出しが渡した作業フォルダー。ルールも編集の判定もこれを使うので、なければ判定できない。 */
export function workingFolder(cwd: unknown): string {
  if (typeof cwd !== "string" || !cwd) throw new Error("cwd がありません。");
  return cwd;
}

export function parseHook(call: Hook) {
  const { cwd, tool_name } = call;
  if (typeof tool_name !== "string" || !tool_name) throw new Error("tool_name がありません。");
  if (tool_name === "Bash") return { cwd, command: inputString(call, "command") };
  // パスの起点になる作業フォルダーは、ここで確かめて、編集と一緒に返す。
  return { cwd, edits: edits(call).map((edit) => ({ ...edit, from: workingFolder(cwd) })) };
}

export function deny(permissionDecisionReason: string) {
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason },
  });
}

export function notifyBeforeTool(additionalContext: string) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext } });
}

export function notifyAfterEdit(additionalContext: string) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } });
}

/** deny と notifyBeforeTool の出力を読む。 */
export function beforeToolAnswer(output: string): { denied?: string; notice?: string } {
  const { hookSpecificOutput } = JSON.parse(output) as { hookSpecificOutput: { permissionDecisionReason?: string; additionalContext?: string } };
  return { denied: hookSpecificOutput.permissionDecisionReason, notice: hookSpecificOutput.additionalContext };
}

/** notifyAfterEdit の出力を読む。 */
export const afterEditAnswer = (output: string) => (JSON.parse(output) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;

export const LATE = "フックの制限時間に間に合いませんでした。";

/** 時間切れのフックを止めるシグナル。 */
const STOP = "SIGTERM";

/** 同じ呼び出しを渡して、フックを別のフォルダーで動かし、標準出力を返す。args は Node.js への引数。timeout（ミリ秒）を過ぎたら、フックが始めたコマンドも一緒に止める。 */
export async function runHook(cwd: string, args: string[], call: Hook, { timeout, env }: { timeout?: number; env?: NodeJS.ProcessEnv } = {}) {
  // detached gives the hook its own process group, so that the commands it starts can be stopped with it.
  const hook = spawn(process.execPath, args, { cwd, env, detached: timeout !== undefined });
  const timer = timeout && setTimeout(() => {
    try {
      process.kill(-hook.pid!, STOP);
    } catch (error) {
      // The hook has already ended by itself. Linux reports ESRCH, and macOS can report EPERM.
      if (!["ESRCH", "EPERM"].includes((error as NodeJS.ErrnoException).code!)) throw error;
    }
  }, timeout);
  // A hook that stops early leaves its input unread. Its exit status already says why.
  hook.stdin.on("error", () => {});
  hook.stdin.end(JSON.stringify(call));
  try {
    const [stdout, stderr, [status, signal]] = await Promise.all([text(hook.stdout), text(hook.stderr), once(hook, "exit") as Promise<[number | null, NodeJS.Signals | null]>]);
    // kill also succeeds on a hook that has just ended, so only the exit tells whether it was stopped.
    if (signal === STOP) throw new Error(LATE);
    if (status !== 0) throw new Error(stderr.trim() || `フックが終了コード ${status} で止まりました。`);
    return stdout;
  } finally {
    clearTimeout(timer);
  }
}
