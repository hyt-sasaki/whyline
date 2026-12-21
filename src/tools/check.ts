import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX, requireBase } from "../kernel/evaluability.ts";
import type { Violation } from "../kernel/graph.ts";
import type { ToolMeta } from "../kernel/permissions.ts";
import { changedDefinition } from "../kernel/changes.ts";
import { reportChecks, ledgerViolations } from "../kernel/check-output.ts";

export const meta = { name: "check", category: "check" } as const satisfies ToolMeta;

async function check(args: string[]): Promise<number> {
  if (args.length !== 0 && (args.length !== 2 || args[0] !== "--base" || !args[1])) {
    throw new Error("Usage: whyline check [--base <ref>]");
  }
  const base = requireBase(args[1] ? [args[1]] : ["refs/remotes/origin/main", "refs/heads/main"]);
  const kit = join(import.meta.dirname, "../..");
  const dir = join(process.cwd(), "ledger");
  // Importing tool metadata in the launcher must not initialize Oxigraph before re-exec.
  const { addVerificationEdges, ledgerFiles, loadGraph, pendingRules, runRule } = await import("../kernel/graph.ts");
  const files = ledgerFiles(dir, join(kit, "ledger", "schema.cue"));
  const graph = loadGraph(files, () => changedDefinition(files, base));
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
