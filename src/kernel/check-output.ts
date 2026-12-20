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

export function reportChecks(entries: CheckEntry[], rules: number, started: number): number {
  let violations = 0;
  for (const { rule, verdict, id, message, fix } of entries) {
    console.log(JSON.stringify({ rule, verdict, id, message, fix }));
    if (verdict === "violation") violations++;
  }
  console.log(JSON.stringify({ rules, violations, elapsedMs: Math.round(performance.now() - started) }));
  return violations ? 1 : 0;
}
