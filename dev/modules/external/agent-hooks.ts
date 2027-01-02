import { readFileSync } from "node:fs";

type Specific = Partial<Record<"hookEventName" | "permissionDecision" | "permissionDecisionReason" | "additionalContext", string>>;

/** フックが標準出力に返した答え。ここに書いていない項目も、落とさずにそのまま返す。 */
export function hookAnswer(stdout: string): { hookSpecificOutput: Specific } {
  const answer = JSON.parse(stdout) as { hookSpecificOutput?: Record<string, unknown> } | null;
  const specific = answer?.hookSpecificOutput;
  const texts = [specific?.hookEventName, specific?.permissionDecision, specific?.permissionDecisionReason, specific?.additionalContext];
  if (!specific || typeof specific !== "object" || texts.some((value) => value !== undefined && typeof value !== "string")) {
    throw new Error(`フックの答えの形が違います: ${stdout}`);
  }
  return answer as { hookSpecificOutput: Specific };
}

export const denies = (stdout: string) => hookAnswer(stdout).hookSpecificOutput.permissionDecision === "deny";

type Group = { matcher?: string; hooks: { type?: string; command: string; timeout?: number }[] };

/** Claude Code か Codex の設定ファイルに書いた、event のフック。 */
export function hookGroups(file: string, event: "PreToolUse" | "PostToolUse" | "SessionStart"): Group[] {
  const settings = JSON.parse(readFileSync(file, "utf8")) as { hooks: Record<string, Group[] | undefined> };
  return settings.hooks[event] ?? [];
}
