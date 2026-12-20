import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TestEvent } from "node:test/reporters";
import { ledgerViolations, reportChecks, type CheckEntry } from "../kernel/check-output.ts";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "test", category: "test" } as const satisfies ToolMeta;
type Outcome = { name: string; result: "pass" | "fail" | "error"; detail?: string };

// As a Node test reporter, keep test output separate from whyline's JSON lines.
export default async function* testReport(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const { type, data } of events) {
    if (type === "test:pass" && data.details.type === "test" && !data.skip && !data.todo) {
      yield JSON.stringify({ name: data.name, result: "pass" }) + "\n";
    }
    if (type === "test:fail" && !data.todo) {
      const error = data.details.error as Error & { failureType?: string; exitCode?: number };
      if (error.failureType === "subtestsFailed") continue;
      const result = error.failureType === "testCodeFailure" && error.exitCode === undefined ? "fail" : "error";
      yield JSON.stringify({ name: data.name, result, detail: error.message }) + "\n";
    }
  }
}

function typeCheck(file: string, kit: string): string | undefined {
  const project = process.cwd();
  // The project's compiler takes precedence for installed kits; the kit checkout has its own compiler.
  const local = join(project, "node_modules/typescript/bin/tsc");
  const compiler = existsSync(local) ? local : join(kit, "node_modules/typescript/bin/tsc");
  if (!existsSync(compiler)) throw new Error("実装待ちのテストの型検査には TypeScript が必要です");
  const result = spawnSync(process.execPath, [compiler, "--ignoreConfig", "--noEmit", "--strict", "--skipLibCheck",
    "--module", "nodenext", "--target", "esnext", "--allowImportingTsExtensions",
    "--types", "node", "--typeRoots", [project, kit].map((root) => join(root, "node_modules/@types")).join(","), file,
  ], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status === null) throw new Error(`型検査が終了しませんでした: ${result.signal}`);
  if (result.status !== 0) return (result.stdout + result.stderr).trim() || `終了コード ${result.status}`;
}

function execute(file: string): Outcome[] {
  // An acceptance test can invoke whyline test in a fixture; start a new Node test runner.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, [
    "--test", "--test-reporter", import.meta.url, file,
  ], { encoding: "utf8", env, maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status === null) throw new Error(`受け入れテストが終了しませんでした: ${result.signal}`);
  const outcomes = result.stdout.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Outcome);
  if (result.status !== 0 && !outcomes.some(({ result }) => result !== "pass")) {
    return [...outcomes, { name: file, result: "error", detail: result.stderr.trim() || `終了コード ${result.status}` }];
  }
  return outcomes;
}

async function test(args: string[]): Promise<number> {
  if (args.length > 0) throw new Error("Usage: whyline test");
  const started = performance.now();
  const root = process.cwd();
  const kit = join(import.meta.dirname, "../..");
  const { ledgerFiles, loadGraph, pendingRules, ruleReq } = await import("../kernel/graph.ts");
  const graph = loadGraph(ledgerFiles(join(root, "ledger"), join(kit, "ledger/schema.cue")));
  if ("diagnostic" in graph) return reportChecks(ledgerViolations(graph.diagnostic), 0, started);
  const pending = pendingRules(graph.store);
  const dir = join(root, "acceptance");
  const entries: CheckEntry[] = [];
  if (!existsSync(dir)) return reportChecks(entries, 0, started);
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile() && file.name.endsWith(".test.ts"))
    .map((file) => join(file.parentPath, file.name)).sort();
  for (const file of files) {
    const name = basename(file);
    const req = ruleReq(name);
    const id = req ?? name;
    const waiting = req !== undefined && pending.has(req);
    const typeError = waiting ? typeCheck(file, kit) : undefined;
    const outcomes = execute(file);
    const row = (message: string, fix: string, verdict: CheckEntry["verdict"] = "violation") => {
      entries.push({ id, rule: "REQ-8nye", verdict, message: `${name}: ${message}`, fix });
    };
    if (typeError !== undefined) row(`型検査に失敗しました: ${typeError}`, "受け入れテストの型の誤りを直してください");
    if (waiting && outcomes.length === 0) {
      row("実際に失敗するテストがありません", "実装待ちの振る舞いを確かめるテストを実行してください");
    }
    for (const outcome of outcomes) {
      if (outcome.result === "pass") {
        if (waiting) row(`実装待ちのテスト「${outcome.name}」が通りました`, `実装済みなら ledger/pending/${id}.cue を削除し、未実装ならテストを直してください`);
      } else if (outcome.result === "fail" && waiting && typeError === undefined) {
        row(`実装待ちのテスト「${outcome.name}」が失敗しました: ${outcome.detail}`, "実装でテストを通し、実装待ちの印を外してください", "pending");
      } else if (outcome.result === "error" || !waiting) {
        row(`テスト「${outcome.name}」が失敗しました: ${outcome.detail}`, "テストの失敗を確認し、原因を直してください");
      }
    }
  }
  return reportChecks(entries, 0, started);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await test(process.argv.slice(2));
  } catch (error) {
    console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
