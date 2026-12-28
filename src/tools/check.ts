import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkPolicy } from "../external/opa.ts";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX, baseFromArgs, checkLedger } from "../kernel/evaluability.ts";
import { ledgerFiles } from "../kernel/ledger-files.ts";
import type { Violation } from "../kernel/graph.ts";
import type { ToolMeta } from "../kernel/permissions.ts";
import { changedDefinition, pathMismatches, trackedFiles } from "../kernel/changes.ts";
import { onCommitRange } from "../kernel/paths.ts";
import { reportChecks, ledgerViolations, type CheckEntry } from "../kernel/check-output.ts";

export const meta = { name: "check", category: "check" } as const satisfies ToolMeta;

export async function check(args: string[]) {
  const base = baseFromArgs(meta.name, args);
  const kit = join(import.meta.dirname, "../..");
  const dir = join(process.cwd(), "ledger");
  const files = ledgerFiles(dir, join(kit, "ledger", "schema.cue"));
  // Start CUE while Oxigraph loads, only after the launcher has applied the tool permissions.
  const [ledger, { addVerificationEdges, ledgerStore, pendingRules, runRule }] = await Promise.all([
    checkLedger(files), import("../kernel/graph.ts"),
  ]);
  const head = trackedFiles("HEAD");
  let violations: Violation[];
  let rules = 0;
  let pending = new Set<string>();
  if ("diagnostic" in ledger) {
    violations = ledgerViolations(ledger.diagnostic);
  } else {
    let split: string | undefined;
    const extra = changedDefinition(files, base, head, Object.keys(ledger.paths).length > 0, (fix) => { split = fix; });
    const store = ledgerStore(files, extra, ledger.jsonld);
    pending = pendingRules(store);
    addVerificationEdges(store, process.cwd());
    const rulesDir = join(kit, "rules");
    const names = readdirSync(rulesDir).filter((name) => name.endsWith(".rq")).sort();
    violations = names.flatMap((name) => runRule(store, join(rulesDir, name)));
    for (const entry of violations) {
      if (entry.rule === "REQ-2cmn" && split) entry.fix = split;
    }
    const { unmatchedPrefixes, unclassified } = pathMismatches(ledger.paths, ledger.kinds, head.paths);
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
        fix: `ledger/paths.cue に paths: ${JSON.stringify(id)}: "impl" のように 1 行足してください。`
          + "実装は impl、規則や検査の道具は check、検査を動かす設定は hard、要求や受け入れテストは contract、どちらの側にも属さないものは free を選びます。",
      });
    }
    rules = names.length;
  }
  const entries: CheckEntry[] = violations.map((entry) => ({
    ...entry, verdict: pending.has(entry.rule) ? "pending" : "violation",
  }));
  return { entries, rules };
}

export async function runCheck(args: string[]): Promise<number> {
  try {
    let range: string | undefined;
    const { entries, rules } = await onCommitRange.run(({ fork, head }) => {
      range = `変更の検査は基点 ${fork} から HEAD ${head} までです。`
        + "コミットしていない変更はこの検査に含みません。定義ファイルとテストは手元から読みます。";
    }, check, args);
    const selected = existsSync("policy") && readdirSync("policy", { recursive: true, withFileTypes: true })
      .some((file) => file.isFile() && file.name.endsWith(".rego"));
    if (selected) await checkPolicy();
    else console.error("コマンドの決まり：なし");
    if (range) console.error(range);
    return reportChecks(entries, rules);
  } catch (error) {
    console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
    return CANNOT_EVALUATE;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await runCheck(process.argv.slice(2));
}
