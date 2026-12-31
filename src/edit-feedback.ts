import { canStart } from "./kernel/check-node.ts";

async function editFeedback() {
  const { notifyAfterEdit } = await import("./external/agent-hook.ts");
  const { tuneCueForHook } = await import("./external/cue.ts");
  const { disableLazyFetch, useHookProject } = await import("./external/git.ts");
  const { check } = await import("./tools/check.ts");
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
}

if (await canStart("edit-feedback")) {
  try {
    await editFeedback();
  } catch (error) {
    const { CANNOT_EVALUATE_PREFIX } = await import("./kernel/evaluability.ts");
    console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
