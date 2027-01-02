import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkPolicy, hasPolicy } from "../external/opa.ts";
import { baseFromArgs, checkLedger, reportStop } from "../kernel/evaluability.ts";
import { ledgerFiles } from "../kernel/ledger-files.ts";
import type { Violation } from "../kernel/graph.ts";
import type { ToolMeta } from "../kernel/permissions.ts";
import { changedDefinition, pathClasses, pathMismatches, trackedFiles } from "../kernel/changes.ts";
import { committedChanges } from "../kernel/paths.ts";
import { versionDrift } from "../kernel/version-drift.ts";
import { reportChecks, ledgerViolations, type CheckEntry } from "../kernel/check-output.ts";

export const meta = { name: "check", category: "check", usage: "whyline check [--base <ref>]" } as const satisfies ToolMeta;

// パスの分類を使う検査。番号と名前は、違反にも、調べていないという知らせにも使う。
const mixedCheck = { rule: "SPEC-2cmn", name: "検査側と実装側を同じ差分で変えていないか" };
const prefixCheck = { rule: "SPEC-8x8h", name: "分類や変更の種類に書いた先頭が、ファイルに当たるか" };
const unclassifiedCheck = { rule: "SPEC-zvpj", name: "分類のないファイルがないか" };

export async function check(args: string[]) {
  const base = baseFromArgs(meta, args);
  const kit = join(import.meta.dirname, "../..");
  const dir = join(process.cwd(), "ledger");
  const files = ledgerFiles(dir, join(kit, "ledger", "schema.cue"));
  // Start CUE while Oxigraph loads, only after the launcher has applied the tool permissions.
  const [ledger, drift, { addVerificationEdges, ledgerStore, pendingRules, runRule }] = await Promise.all([
    checkLedger(files), versionDrift(), import("../kernel/graph.ts"),
  ]);
  let range: { fork: string; head: string } | undefined;
  let skipped: typeof mixedCheck[] = [];
  let violations: Violation[];
  let rules = 0;
  let pending = new Set<string>();
  if ("diagnostic" in ledger) {
    violations = ledgerViolations(ledger.diagnostic);
  } else {
    const committed = committedChanges(base);
    range = { fork: committed.fork, head: committed.head };
    const head = trackedFiles(committed.head);
    let split: string | undefined;
    const extra = changedDefinition(files, committed, head, Object.keys(ledger.paths).length > 0, (fix) => { split = fix; });
    const store = ledgerStore(files, extra, ledger.jsonld);
    pending = pendingRules(store);
    addVerificationEdges(store, process.cwd());
    const rulesDir = join(kit, "rules");
    const names = readdirSync(rulesDir).filter((name) => name.endsWith(".rq")).sort();
    violations = names.flatMap((name) => runRule(store, join(rulesDir, name)));
    for (const entry of violations) {
      if (entry.rule === mixedCheck.rule && split) entry.fix = split;
    }
    violations.push(...drift);
    const { unmatchedPrefixes, unclassified } = pathMismatches(ledger.paths, { ...ledger.kinds, ...ledger.reads }, head.paths);
    for (const prefix of unmatchedPrefixes) {
      violations.push({
        rule: prefixCheck.rule, id: prefix,
        message: `先頭「${prefix}」は HEAD のどのファイルにも当たりません。`,
        fix: `ledger/paths.cue の「${prefix}」を HEAD にあるパスに直すか、削除してください。フォルダーの末尾には / を付けてください。`,
      });
    }
    for (const id of unclassified) {
      const kind = id.endsWith("/") ? "最初のフォルダー" : "ルートのファイル";
      violations.push({
        rule: unclassifiedCheck.rule, id,
        message: `HEAD の${kind}「${id}」に分類がありません。`,
        fix: `ledger/paths.cue に paths: ${JSON.stringify(id)}: "impl" のように 1 行足してください。`
          + "実装は impl、ルールや検査のツールは check、検査を動かす設定は hard、要求や受け入れテストは contract、どちらの側にも属さないものは free を選びます。",
      });
    }
    const classes = pathClasses(committed, ledger.paths);
    if (classes.state === "absent") {
      skipped = [mixedCheck, unclassifiedCheck, ...Object.keys(ledger.kinds).length ? [] : [prefixCheck]];
    } else if (classes.state === "removed") {
      const { rows, changed } = classes;
      const shown = rows.map((file) => `git show ${committed.fork}:./${file}`).join("、");
      violations.push({
        rule: "SPEC-5tdj", id: "paths",
        message: "比較元のコミットにあったパスの分類（paths）が、手元に 1 行もありません。検査側と実装側を同じ差分で変えても、止まらなくなります。",
        fix: rows.length
          ? `${rows.join("、")} に、比較元のコミットの paths の行を戻してください。比較元のコミットの行は ${shown} で見られます。`
            + "当たるファイルがなくなった行は、ほかの行が 1 行でも残るなら消せます。"
          : `${changed.join("、")} を足したか変えたことで、paths の行がすべて無効になりました。行がまた有効になるように直してください。`,
      });
    }
    rules = names.length;
  }
  const entries: CheckEntry[] = violations.map((entry) => ({
    ...entry, verdict: pending.has(entry.rule) ? "pending" : "violation",
  }));
  return { entries, rules, range, skipped };
}

function policyFiles() {
  const root = lstatSync("policy", { throwIfNoEntry: false });
  if (!root?.isDirectory()) return root ? [{ path: "policy", type: root.isFile() ? "file" : "link" }] : [];
  return readdirSync("policy", { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory())
    .map((entry) => ({ path: join(entry.parentPath, entry.name), type: entry.isFile() ? "file" : "link" }));
}

export async function runCheck(args: string[]): Promise<number> {
  try {
    const { entries, rules, range, skipped } = await check(args);
    const policy = policyFiles();
    if (hasPolicy(policy)) await checkPolicy(policy.map(({ path }) => path));
    else console.error("コマンドのルール（policy/）：なし");
    if (range) {
      console.error(`変更の検査は比較元のコミット ${range.fork} から HEAD ${range.head} までです。`
        + "コミットしていない変更はこの検査に含みません。定義ファイルとテストは手元から読みます。");
    }
    if (skipped.length) {
      console.error("ledger/paths.cue にパスの分類（paths）が 1 行もないので、次の検査は調べていません："
        + skipped.map(({ rule, name }) => `${rule}（${name}）`).join("、") + "。");
    }
    return reportChecks(entries, { rules });
  } catch (error) {
    return reportStop(error);
  }
}

if (import.meta.main) {
  process.exitCode = await runCheck(process.argv.slice(2));
}
