import { reviewChanges } from "../kernel/changes.ts";
import { baseFromArgs, CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } from "../kernel/evaluability.ts";
import { PATH_TABLE, type ReadMode } from "../kernel/paths.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "route", category: "derive" } as const satisfies ToolMeta;

const names = { diff: "差分を読む", summary: "要点を読む", drift: "ずれだけ見る" };

function route(diff: ReturnType<typeof reviewChanges>) {
  const reads: Record<ReadMode, string[]> = { diff: [], summary: [], drift: [] };
  for (const { path, mode } of diff?.paths ?? []) reads[mode].push(path);
  for (const paths of Object.values(reads)) paths.sort();
  const route = reads.diff.length ? "diff" : reads.summary.length ? "summary" : "drift";
  const added = (diff?.added ?? []).map(({ key, prefix, value }) =>
    `${PATH_TABLE} の ${key} に「${prefix}」を「${value}」として追加しました。`);
  const reasons = [...added, ...reads[route].map((path) => `${path} は「${names[route]}」です。`)];
  return { route, reasons: reasons.length ? reasons : ["読み方を数えるパスはありません。"], reads } as const;
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    const text = args[0] === "--text" || args.at(-1) === "--text";
    if (text) args.splice(args.indexOf("--text"), 1);
    const diff = reviewChanges(baseFromArgs(meta.name, args));
    const result = route(diff);
    if (text) {
      console.log(`レビューの区分は「${names[result.route]}」です。\n`);
      // Indent every line so filenames in the reasons stay literal in Markdown.
      for (const reason of result.reasons) console.log(reason.replace(/^/gm, "    "));
    } else {
      console.log(JSON.stringify({ ...result, kinds: diff?.kinds ?? [] }));
    }
  } catch (error) {
    console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
