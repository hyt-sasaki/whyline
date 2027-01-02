// The hooks that run after an agent edits a file (REQ-x7kd), shared by the acceptance test and the time check.
import type { TestContext } from "node:test";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { hookGroups } from "../dev/modules/external/agent-hooks.ts";
import { commit, git } from "../test-support/commit.ts";
import { spawnTimed } from "../test-support/cpu-time.ts";
import { KIT, kitCopy } from "../test-support/run.ts";

/** The tools of each agent that edit files, and some that do not. */
export const AGENTS = [
  { settings: ".claude/settings.json", edits: ["Edit", "Write", "NotebookEdit"], others: ["Bash", "Read"] },
  { settings: ".codex/hooks.json", edits: ["apply_patch"], others: ["Bash"] },
];

export function hooksFor(settings: string, tool: string): string[] {
  return hookGroups(join(KIT, settings), "PostToolUse")
    .filter(({ matcher }) => !matcher || matcher === "*" || new RegExp(`^(?:${matcher})$`).test(tool))
    .flatMap((group) => group.hooks.map(({ command }) => command));
}

/**
 * ふだんの編集と同じ状態の複製。main から 1 ファイルを変えてコミットしたブランチにする。
 * main と同じ中身では、差分を調べる処理が動かず、何倍も速く終わる。
 */
export function changedKit(t?: TestContext): string {
  const kit = kitCopy(t);
  git(kit, "switch", "-qc", "topic");
  appendFileSync(join(kit, "src/main.ts"), "// 変更\n");
  commit(kit, {});
  return kit;
}

/** どのエージェントでも、編集のあとに同じコマンドが動く。違うコマンドになったら、それぞれを測る。 */
export function editHooks(): { command: string; tool: string }[] {
  const hooks = AGENTS.flatMap(({ settings, edits: [tool] }) => hooksFor(settings, tool).map(command => ({ command, tool })));
  return [...new Map(hooks.map(hook => [hook.command, hook])).values()];
}

/** Run a hook command of the copy `kit` as the agent does after `tool` edited `file`. */
export function runHook(kit: string, command: string, tool: string, file: string, env: { PATH?: string } = {}) {
  const path = join(kit, file);
  const toolInput = {
    Edit: { file_path: path, old_string: "a", new_string: "b" },
    Write: { file_path: path, content: "x" },
    NotebookEdit: { notebook_path: join(kit, "n.ipynb"), new_source: "x" },
    apply_patch: { command: `*** Begin Patch\n*** Add File: ${file}\n+x\n*** End Patch` },
  } as Record<string, object>;
  // Agents may start in a subdirectory.
  const cwd = join(kit, "src");
  return spawnTimed(["sh", "-c", command], {
    cwd, timeout: 30_000,
    env: { ...process.env, CLAUDE_PROJECT_DIR: kit, MISE_TRUSTED_CONFIG_PATHS: kit, ...env },
    input: JSON.stringify({
      session_id: "s", transcript_path: null, cwd, permission_mode: "default", hook_event_name: "PostToolUse",
      tool_name: tool, tool_use_id: "u", tool_input: toolInput[tool], tool_response: {},
    }),
  });
}
