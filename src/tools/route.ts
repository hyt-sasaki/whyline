import { fileURLToPath } from "node:url";
import { implementationSize, reviewChanges } from "../kernel/changes.ts";
import { baseFromArgs, CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } from "../kernel/evaluability.ts";
import { PATH_TABLE } from "../kernel/paths.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "route", category: "derive" } as const satisfies ToolMeta;

// DEC-km0x. Apply the weight once to the totals, never round individual files.
const limits = { lines: 400, bytes: 32_000, deletionDivisor: 10 };

async function route(diff: ReturnType<typeof reviewChanges>) {
  const all = (diff?.added ?? []).map(({ key, prefix, value }) =>
    `${PATH_TABLE} の ${key} に「${prefix}」を「${value}」として追加しました。`);
  const contract: string[] = [];
  const impl = new Set<string>();
  for (const { path, classes } of diff?.paths ?? []) {
    const [before, after] = classes;
    const reason = before === after ? `${path} は「${before ?? "未分類"}」です。`
      : `${path} は基点で「${before ?? "未分類"}」、HEAD で「${after ?? "未分類"}」です。`;
    if (path === PATH_TABLE || classes.some((c) => c === undefined || c === "check" || c === "hard")) all.push(reason);
    else if (classes.includes("contract")) contract.push(reason);
    else if (classes.includes("impl")) impl.add(path);
  }
  if (all.length) return { route: "read-all", reasons: all };
  if (contract.length) return { route: "read-contract", reasons: contract };
  if (!diff || !impl.size) return { route: "auto-merge", reasons: ["集計対象の差分は 0 行です。"] };

  const size = await implementationSize(diff.fork, impl, diff.gitlinks);
  if ("unknown" in size) return { route: "read-contract", reasons: [`${size.unknown} の行数が分かりません。`] };
  const lines = size.added.lines + size.deleted.lines / limits.deletionDivisor;
  const bytes = size.added.bytes + size.deleted.bytes / limits.deletionDivisor;
  return {
    route: lines > limits.lines || bytes > limits.bytes ? "read-contract" : "auto-merge",
    reasons: [`削除分を 1/${limits.deletionDivisor} で数えると、実装の差分は ${lines} 行、${bytes} バイトです。上限は ${limits.lines} 行、${limits.bytes} バイトです。`],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const diff = reviewChanges(baseFromArgs(meta.name, process.argv.slice(2)));
    console.log(JSON.stringify({ ...await route(diff), kinds: diff?.kinds ?? [] }));
  } catch (error) {
    console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
