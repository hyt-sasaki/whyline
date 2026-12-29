// The hooks that run after an agent edits a file (REQ-x7kd), shared by the acceptance test and the time check.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KIT } from "./run.ts";

/** The tools of each agent that edit files, and some that do not. */
export const AGENTS = [
  { settings: ".claude/settings.json", edits: ["Edit", "Write", "NotebookEdit"], others: ["Bash", "Read"] },
  { settings: ".codex/hooks.json", edits: ["apply_patch"], others: ["Bash"] },
];

export function hooksFor(settings: string, tool: string): string[] {
  const groups: { matcher?: string; hooks: { command: string }[] }[] =
    JSON.parse(readFileSync(join(KIT, settings), "utf8")).hooks.PostToolUse ?? [];
  return groups.filter(({ matcher }) => !matcher || matcher === "*" || new RegExp(`^(?:${matcher})$`).test(tool))
    .flatMap((group) => group.hooks.map(({ command }) => command));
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
  const { status, stdout, stderr } = spawnSync("sh", ["-c", command], {
    cwd, encoding: "utf8", timeout: 30_000,
    env: { ...process.env, CLAUDE_PROJECT_DIR: kit, MISE_TRUSTED_CONFIG_PATHS: kit, ...env },
    input: JSON.stringify({
      session_id: "s", transcript_path: null, cwd, permission_mode: "default", hook_event_name: "PostToolUse",
      tool_name: tool, tool_use_id: "u", tool_input: toolInput[tool], tool_response: {},
    }),
  });
  return { status, stdout, stderr };
}
