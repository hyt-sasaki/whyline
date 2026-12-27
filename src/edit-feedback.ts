import { CANNOT_EVALUATE_PREFIX } from "./kernel/evaluability.ts";
import { check } from "./tools/check.ts";

try {
  process.env.GIT_NO_LAZY_FETCH = "1";
  // Reduce worker and garbage collection overhead in the short-lived CUE processes.
  process.env.GOMAXPROCS ??= "2";
  process.env.GOGC ??= "300";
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
    const additionalContext = summary + (details || "\n全件は mise exec -- node src/main.ts check で確認してください。");
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } }));
  }
} catch (error) {
  console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
