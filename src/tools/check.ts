import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX, baseFromArgs } from "../kernel/evaluability.ts";
import type { Violation } from "../kernel/graph.ts";
import type { ToolMeta } from "../kernel/permissions.ts";
import { changedDefinition, pathMismatches, trackedFiles } from "../kernel/changes.ts";
import { reportChecks, ledgerViolations } from "../kernel/check-output.ts";

export const meta = { name: "check", category: "check" } as const satisfies ToolMeta;

async function check(args: string[]): Promise<number> {
  const base = baseFromArgs(meta.name, args);
  const kit = join(import.meta.dirname, "../..");
  const dir = join(process.cwd(), "ledger");
  // Importing tool metadata in the launcher must not initialize Oxigraph before re-exec.
  const { addVerificationEdges, ledgerFiles, loadGraph, pendingRules, runRule } = await import("../kernel/graph.ts");
  const files = ledgerFiles(dir, join(kit, "ledger", "schema.cue"));
  const head = trackedFiles("HEAD");
  const graph = loadGraph(files, () => changedDefinition(files, base, head));
  let violations: Violation[];
  let rules = 0;
  let pending = new Set<string>();
  if ("diagnostic" in graph) {
    violations = ledgerViolations(graph.diagnostic);
  } else {
    pending = pendingRules(graph.store);
    addVerificationEdges(graph.store, process.cwd());
    const rulesDir = join(kit, "rules");
    const names = readdirSync(rulesDir).filter((name) => name.endsWith(".rq")).sort();
    violations = names.flatMap((name) => runRule(graph.store, join(rulesDir, name)));
    const { unmatchedPrefixes, unclassified } = pathMismatches(files, head.paths);
    for (const prefix of unmatchedPrefixes) {
      violations.push({
        rule: "REQ-8x8h", id: prefix,
        message: `先頭「${prefix}」は HEAD のどのファイルにも当たりません。`,
        fix: `ledger/paths.cue の「${prefix}」を HEAD にあるパスに直すか、削除してください。フォルダーの末尾には / を付けてください。`,
      });
    }
    for (const id of unclassified) {
      const kind = id.endsWith("/") ? "最初のフォルダー" : "ルートのファイル";
      violations.push({
        rule: "REQ-zvpj", id,
        message: `HEAD の${kind}「${id}」に分類がありません。`,
        fix: `先の PR で ledger/paths.cue の paths に${kind}「${id}」の分類を 1 行足してください。検査側でも実装側でもなければ free にしてください。`,
      });
    }
    rules = names.length;
  }
  return reportChecks(violations.map((entry) => ({
    ...entry, verdict: pending.has(entry.rule) ? "pending" : "violation",
  })), rules);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await check(process.argv.slice(2));
  } catch (error) {
    console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
