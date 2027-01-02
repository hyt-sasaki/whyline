import { canStart } from "./kernel/check-node.ts";

// Claude Code moves longer answers to a file and shows only the start.
const LIMIT = 10_000;

/** いまのフォルダーの違反を、limit 文字までにまとめる。なければ空文字。 */
async function violationsHere(limit: number, signal?: AbortSignal) {
  const { tuneCueForHook } = await import("./external/cue.ts");
  const { check } = await import("./tools/check.ts");
  tuneCueForHook(signal);
  const { entries } = await check([]);
  const violations = entries.filter(({ verdict }) => verdict === "violation");
  if (!violations.length) return "";
  const summary = `whyline check で違反が ${violations.length} 件見つかりました。`;
  let details = "";
  for (const { rule, id, message, fix } of violations) {
    const detail = `\n\n${id}（${rule}）\n${message}\n${fix}`;
    // Keep each diagnostic with its fix within Claude Code's context limit.
    if (summary.length + details.length + detail.length <= limit) details += detail;
  }
  const cli = import.meta.filename.endsWith(".ts") ? "node src/main.ts" : "whyline";
  return summary + (details || `\n全件は mise exec -- ${cli} check で確認してください。`);
}

/** violationsHere が timeout ミリ秒で終わらなければ、待っている cue を止めて、理由を知らせる。 */
async function violationsInTime(limit: number, timeout: number) {
  const { LATE } = await import("./external/agent-hook.ts");
  const signal = AbortSignal.timeout(timeout);
  try {
    return await violationsHere(limit, signal);
  } catch (error) {
    throw signal.aborted ? new Error(`いまのフォルダーで判定できません。\n${LATE}`, { cause: error }) : error;
  }
}

async function editFeedback() {
  const { afterEditAnswer, notifyAfterEdit, parseHook, readPostToolUse } = await import("./external/agent-hook.ts");
  const { disableLazyFetch, useHookProject } = await import("./external/git.ts");
  const { FEEDBACK_MS, ONLY_HERE, hookTargets, runInWorktree } = await import("./kernel/edit-hook.ts");
  useHookProject();
  disableLazyFetch();

  // 別の worktree から動かし直されたときは、そこだけを調べる。
  const [mode, limit] = process.argv.slice(2);
  if (mode === ONLY_HERE) {
    const found = await violationsHere(Number(limit));
    if (found) console.log(notifyAfterEdit(found));
    return;
  }

  let call: ReturnType<typeof readPostToolUse> | undefined;
  try {
    call = readPostToolUse();
    parseHook(call);
  } catch {
    call = undefined; // どこを編集したか分からなくても、いまのフォルダーは調べられる。
  }
  const { edits, elsewhere } = call ? hookTargets(call) : { edits: [], elsewhere: [] };
  const here = edits.length > 0 || !elsewhere.length;
  // 2 か所以上を調べるときは、worktree の場所と、調べられなかった理由の分を空けておく。
  const share = elsewhere.length ? Math.floor(LIMIT / (elsewhere.length + Number(here))) - 500 : LIMIT;
  const timeout = Math.max(1, Math.round(FEEDBACK_MS - performance.now()));
  const answers = await Promise.allSettled([
    ...elsewhere.map(async (root) => {
      const { at, stdout } = await runInWorktree(root, import.meta.filename, call!, {
        args: [String(share - root.length)], timeout,
      });
      return stdout && at + afterEditAnswer(stdout);
    }),
    here ? violationsInTime(share, timeout) : "",
  ]);
  const found = answers.flatMap((answer) => answer.status === "fulfilled" && answer.value ? [answer.value] : []);
  const failed = answers.flatMap((answer) => answer.status === "rejected" ? [answer.reason as Error] : []);
  // エージェントが読むのは標準出力だけなので、違反があれば、調べられなかった理由も一緒に出す。
  if (found.length) console.log(notifyAfterEdit([...found, ...failed.map(({ message }) => message)].join("\n\n")));
  else if (failed.length) throw failed.length === 1 ? failed[0] : new Error(failed.map(({ message }) => message).join("\n"));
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
