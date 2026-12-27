import { readFileSync } from "node:fs";

type Edit = { path: string; deletion?: boolean };
type Hook = { cwd: string; hook_event_name: string; tool_name: string; tool_input: Record<string, string> };

function edits({ hook_event_name, tool_name, tool_input }: Hook): Edit[] {
  if (!hook_event_name || !tool_name) throw new Error("missing hook event or tool name");
  if (hook_event_name !== "PreToolUse") return [];
  if (tool_name === "Edit" || tool_name === "Write") return [{ path: tool_input.file_path }];
  if (tool_name === "NotebookEdit") return [{ path: tool_input.notebook_path }];
  if (tool_name !== "apply_patch") return [];

  const lines = tool_input.command.trim().split(/\r?\n/);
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

export function readHook() {
  const call: Hook = JSON.parse(readFileSync(0, "utf8"));
  const { cwd, hook_event_name, tool_name, tool_input } = call;
  if (hook_event_name === "PreToolUse" && tool_name === "Bash") {
    if (typeof tool_input?.command !== "string") throw new Error("missing shell command");
    return { cwd, command: tool_input.command };
  }
  return { cwd, edits: edits(call) };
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
