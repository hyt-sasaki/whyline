import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Violation } from "../kernel/graph.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "check", category: "check" } as const satisfies ToolMeta;

function requireBase(refs: string[]): void {
  for (const ref of refs) {
    const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], { encoding: "utf8" });
    if (result.error) throw result.error;
    if (result.status === 0) return;
    if (result.status !== 1) throw new Error(result.stderr.trim() || "git rev-parse failed");
  }
  throw new Error(`git base not found: ${refs.join(", ")}`);
}

function ledgerViolations(diagnostic: string): Violation[] {
  return diagnostic.split(/\n(?=\S)/).map((message) => ({
    rule: "REQ-gcs4",
    id: /^(?:nodes|pending)\."?((?:GOAL|SPEC|REQ|DEC)-[a-z0-9]+)/i.exec(message)?.[1] ?? "ledger",
    message,
    fix: "定義ファイルをスキーマに合うように直してください。",
  }));
}

async function check(args: string[]): Promise<number> {
  const started = performance.now();
  if (args.length !== 0 && (args.length !== 2 || args[0] !== "--base" || !args[1])) {
    throw new Error("Usage: whyline check [--base <ref>]");
  }
  requireBase(args[1] ? [args[1]] : ["refs/remotes/origin/main", "refs/heads/main"]);
  const kit = join(import.meta.dirname, "../..");
  const dir = join(process.cwd(), "ledger");
  // Importing tool metadata in the launcher must not initialize Oxigraph before re-exec.
  const { addVerificationEdges, ledgerFiles, loadGraph, runRule } = await import("../kernel/graph.ts");
  const graph = loadGraph(ledgerFiles(dir, join(kit, "ledger", "schema.cue")));
  let violations: Violation[];
  let rules = 0;
  if ("diagnostic" in graph) {
    violations = ledgerViolations(graph.diagnostic);
  } else {
    addVerificationEdges(graph.store, process.cwd());
    const rulesDir = join(kit, "rules");
    const names = readdirSync(rulesDir).filter((name) => name.endsWith(".rq")).sort();
    violations = names.flatMap((name) => runRule(graph.store, join(rulesDir, name)));
    rules = names.length;
  }
  for (const { rule, id, message, fix } of violations) {
    console.log(JSON.stringify({ rule, verdict: "violation", id, message, fix }));
  }
  console.log(JSON.stringify({ rules, violations: violations.length, elapsedMs: Math.round(performance.now() - started) }));
  return violations.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await check(process.argv.slice(2));
  } catch (error) {
    console.error("cannot evaluate:", error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}
