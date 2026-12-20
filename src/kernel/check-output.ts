import type { Violation } from "./graph.ts";

export type CheckEntry = Violation & { verdict: "pending" | "violation" };

export function ledgerViolations(diagnostic: string): CheckEntry[] {
  return diagnostic.split(/\n(?=\S)/).map((message) => ({
    rule: "REQ-gcs4",
    verdict: "violation",
    id: /^(?:nodes|pending)\."?((?:GOAL|SPEC|REQ|DEC)-[a-z0-9]+)/i.exec(message)?.[1] ?? "ledger",
    message,
    fix: "定義ファイルをスキーマに合うように直してください。",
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
