// Helpers for the shell command tests: a product repository that chose rules in policy/, and whyline guard
// called the way the PreToolUse hooks of Claude Code and Codex call it (both send Bash with tool_input.command).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { hookAnswer } from "../dev/modules/external/agent-hooks.ts";
import { GOAL, KIT, REQ, GROUP, ledger, makeRepo } from "../test-support/run.ts";

/** policy/ that chooses recommended rules by name, one line each. */
export const chosen = (...names: string[]) => [
  "package policy", "", "import data.whyline.shell", "",
  ...names.map((name) => `deny contains msg if some msg in shell.${name}`), "",
].join("\n");

/** A product repository with these files in policy/. Its path has no links, as the guard reports real paths. */
export function product(t: { after(fn: () => void): void }, policy: Record<string, string>): string {
  const dir = realpathSync(makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    ...Object.fromEntries(Object.entries(policy).map(([name, body]) => [`policy/${name}`, body])),
  }));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export type Answer = { status: number | null; stdout: string; stderr: string };

export async function guard(cwd: string, command: string, env: { PATH?: string } = {}): Promise<Answer> {
  const child = spawn(process.execPath, [join(KIT, "src/main.ts"), "guard"], { cwd, env: { ...process.env, ...env }, timeout: 60_000 });
  const read = async (stream: NodeJS.ReadableStream) => {
    let text = "";
    for await (const chunk of stream.setEncoding("utf8")) text += chunk;
    return text;
  };
  const closed = new Promise<number | null>((resolve, reject) => child.on("error", reject).on("close", resolve));
  child.stdin.on("error", () => {}); // The guard may exit before it reads the input.
  child.stdin.end(JSON.stringify({ session_id: "s", cwd, hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "u", tool_input: { command } }));
  const [stdout, stderr, status] = await Promise.all([read(child.stdout), read(child.stderr), closed]);
  return { status, stdout, stderr };
}

/** The reason of a denial, or undefined when the guard stays silent. Anything else fails. */
export function reason({ status, stdout, stderr }: Answer, label: string): string | undefined {
  assert.equal(status, 0, `${label}\n${stderr}`);
  if (stdout === "") return;
  const { hookEventName, permissionDecision, permissionDecisionReason, ...rest } = hookAnswer(stdout).hookSpecificOutput;
  assert.deepEqual({ hookEventName, permissionDecision, rest }, { hookEventName: "PreToolUse", permissionDecision: "deny", rest: {} }, `${label}\n${stdout}`);
  assert.notEqual(permissionDecisionReason, "", label);
  return permissionDecisionReason;
}

/** Run the calls four at a time: one call starts several processes. */
export async function each<T>(items: readonly T[], run: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();
  await Promise.all(Array.from({ length: 4 }, async () => { for (const item of queue) await run(item); }));
}
