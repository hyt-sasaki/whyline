import { notifyAfterEdit } from "./external/agent-hook.ts";
import { tuneCueForHook } from "./external/cue.ts";
import { disableLazyFetch, useHookProject } from "./external/git.ts";
import { CANNOT_EVALUATE_PREFIX } from "./kernel/evaluability.ts";
import { check } from "./tools/check.ts";

try {
  useHookProject();
  disableLazyFetch();
  tuneCueForHook();
  const { entries } = await check([]);
  const violations = entries.filter(({ verdict }) => verdict === "violation");
  if (violations.length) {
    const summary = `whyline check で違反が ${violations.length} 件見つかりました。`;
    let details = "";
    for (const { rule, id, message, fix } of violations) {
      const detail = `\n\n${id}（${rule}）\n${message}\n${fix}`;
      // Keep each diagnostic with its fix within Claude Code's context limit.
      if (summary.length + details.length + detail.length <= 10_000) details += detail;
    }
    const cli = import.meta.filename.endsWith(".ts") ? "node src/main.ts" : "./node_modules/.bin/whyline";
    const additionalContext = summary + (details || `\n全件は mise exec -- ${cli} check で確認してください。`);
    console.log(notifyAfterEdit(additionalContext));
  }
} catch (error) {
  console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
