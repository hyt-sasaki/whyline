import type { Violation } from "./graph.ts";

export type CheckEntry = Violation & { verdict: "pending" | "violation" };

function ledgerItem(message: string): string {
  const field = /^(?:nodes|pending)\.(?:"((?:[^"\\]|\\.)*)"|([^.:["\s]+))/.exec(message);
  return field?.[1]?.replace(/\\(["\\])/g, "$1") ?? field?.[2] ?? "ledger";
}

function ledgerFix(message: string): string {
  // Look for a schema hint in the first line, excluding quoted values and source locations.
  const description = /^.+: ([^":\n]+):(?:\n|$)/.exec(message)?.[1];
  return description?.includes("してください") ? description : "定義ファイルをスキーマに合うように直してください。";
}

export function ledgerViolations(diagnostic: string): CheckEntry[] {
  return diagnostic.split(/\n(?=\S)/).map((message) => ({
    rule: "REQ-gcs4",
    verdict: "violation",
    id: ledgerItem(message),
    message,
    fix: ledgerFix(message),
  }));
}

export function reportChecks(entries: CheckEntry[], rules: number): number {
  let violations = 0;
  const key = ({ rule, verdict, id, message, fix }: CheckEntry) => JSON.stringify([rule, id, message, fix, verdict]);
  const ordered = entries.map((entry) => [key(entry), entry] as const)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  for (const [, { rule, verdict, id, message, fix }] of ordered) {
    console.log(JSON.stringify({ rule, verdict, id, message, fix }));
    if (verdict === "violation") violations++;
  }
  console.log(JSON.stringify({ rules, violations }));
  return violations ? 1 : 0;
}
