import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { TestEvent } from "node:test/reporters";
import { ledgerViolations, reportChecks, type CheckEntry } from "../kernel/check-output.ts";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "test", category: "glue" } as const satisfies ToolMeta;
type Outcome = { name: string; result: "pass" | "fail" | "error" | "skip" | "todo"; detail?: string };

// As a Node test reporter, keep test output separate from whyline's JSON lines.
export default async function* testReport(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const { type, data } of events) {
    // The cumulative summary can count an empty or interrupted file as a passing test.
    if (type === "test:summary" && data.file !== undefined && data.counts.tests > 0) {
      yield JSON.stringify({ file: data.file }) + "\n";
    }
    if ((type === "test:pass" || type === "test:fail") && (data.skip || data.todo)) {
      yield JSON.stringify({ name: data.name, result: data.skip ? "skip" : "todo" }) + "\n";
      continue;
    }
    if (type === "test:pass" && data.details.type === "test") {
      yield JSON.stringify({ name: data.name, result: "pass" }) + "\n";
    }
    if (type === "test:fail") {
      const error = data.details.error as Error & { failureType?: string; exitCode?: number };
      if (error.failureType === "subtestsFailed") continue;
      // A suite registration failure can also be reported as testCodeFailure.
      const result = data.details.type === "test" && error.failureType === "testCodeFailure" &&
        error.exitCode === undefined ? "fail" : "error";
      yield JSON.stringify({ name: data.name, result, detail: error.message }) + "\n";
    }
  }
}

function typeCheck(file: string, kit: string): string | undefined {
  const project = process.cwd();
  // The project's compiler takes precedence for installed kits; the kit checkout has its own compiler.
  const local = join(project, "node_modules/typescript/bin/tsc");
  const compiler = existsSync(local) ? local : join(kit, "node_modules/typescript/bin/tsc");
  if (!existsSync(compiler)) throw new Error("実装待ちのテストの型検査には TypeScript が必要です。npm i -D typescript @types/node を実行してください");
  // Use an isolated config so TS 5 and 7 compile this file, regardless of the project's include list.
  const dir = mkdtempSync(join(tmpdir(), "whyline-typecheck-"));
  try {
    const config = join(dir, "tsconfig.json");
    writeFileSync(config, JSON.stringify({
      files: [file],
      compilerOptions: {
        noEmit: true, strict: true, skipLibCheck: true, module: "nodenext", target: "esnext",
        allowImportingTsExtensions: true, types: ["node"],
        typeRoots: [project, kit].map((root) => join(root, "node_modules/@types")),
      },
    }));
    const result = spawnSync(process.execPath, [compiler, "--project", config], { encoding: "utf8" });
    if (result.error) throw result.error;
    if (result.status === null) throw new Error(`型検査が終了しませんでした: ${result.signal}`);
    if (result.status !== 0) {
      const diagnostic = (result.stdout + result.stderr).trim();
      if (!/\berror TS\d+:/.test(diagnostic)) throw new Error(`型検査を実行できません: ${diagnostic || result.status}`);
      return diagnostic;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function execute(file: string): { finished: boolean; outcomes: Outcome[] } {
  // An acceptance test can invoke whyline test in a fixture; start a new Node test runner.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, [
    "--test", "--test-reporter", import.meta.url, file,
  ], { encoding: "utf8", env, maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status === null) throw new Error(`受け入れテストが終了しませんでした: ${result.signal}`);
  const reports = result.stdout.trim().split("\n").filter(Boolean)
    .map((line) => JSON.parse(line) as Outcome | { file: string });
  const finished = reports.some((report) => "file" in report && report.file === file);
  const outcomes = reports.filter((report) => "result" in report);
  if (result.status !== 0 && !outcomes.some(({ result }) => result === "fail" || result === "error")) {
    outcomes.push({ name: file, result: "error", detail: result.stderr.trim() || `終了コード ${result.status}` });
  }
  return { finished, outcomes };
}

async function test(args: string[]): Promise<number> {
  if (args.length > 0) throw new Error("Usage: whyline test");
  const root = process.cwd();
  const kit = join(import.meta.dirname, "../..");
  const { acceptanceTests, ledgerFiles, loadGraph, pendingRules } = await import("../kernel/graph.ts");
  const graph = loadGraph(ledgerFiles(join(root, "ledger"), join(kit, "ledger/schema.cue")));
  if ("diagnostic" in graph) return reportChecks(ledgerViolations(graph.diagnostic), 0);
  const pending = pendingRules(graph.store);
  const entries: CheckEntry[] = [];
  for (const { path: file, req } of acceptanceTests(root)) {
    const id = req ?? basename(file);
    const waiting = req !== undefined && pending.has(req);
    const typeError = waiting ? typeCheck(file, kit) : undefined;
    const { finished, outcomes } = execute(file);
    const name = finished ? basename(file) : relative(root, file);
    const row = (message: string, fix: string, verdict: CheckEntry["verdict"] = "violation") => {
      entries.push({ id, rule: "REQ-8nye", verdict, message: `${name}: ${message}`, fix });
    };
    if (typeError !== undefined) row(`型検査に失敗しました: ${typeError}`, "受け入れテストの型の誤りを直してください");
    if (!finished && !outcomes.some(({ result }) => result === "error")) {
      entries.push({
        id, rule: "REQ-29tc", verdict: "violation",
        message: `${name}: 受け入れテストが最後まで動いたことを確認できませんでした`,
        fix: `${name} にテストを 1 件以上書き、途中で終了しないように直してください`,
      });
      continue;
    }
    if (waiting && outcomes.length === 0) {
      row("実際に失敗するテストがありません", "実装待ちの振る舞いを確かめるテストを実行してください");
    }
    for (const outcome of outcomes) {
      if (outcome.result === "skip" || outcome.result === "todo") {
        if (waiting) row(`実装待ちのテスト「${outcome.name}」が ${outcome.result} になっています`, "テストを実行し、未実装の振る舞いを確かめてください");
      } else if (outcome.result === "pass") {
        if (waiting) row(`実装待ちのテスト「${outcome.name}」が通りました`, `実装済みなら ledger/pending/${id}.cue を削除し、未実装ならテストを直してください`);
      } else if (outcome.result === "fail" && waiting && typeError === undefined) {
        row(`実装待ちのテスト「${outcome.name}」が失敗しました: ${outcome.detail}`, "実装でテストを通し、実装待ちの印を外してください", "pending");
      } else if (outcome.result === "error" || !waiting) {
        row(`テスト「${outcome.name}」が失敗しました: ${outcome.detail}`, "テストの失敗を確認し、原因を直してください");
      }
    }
  }
  return reportChecks(entries, 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await test(process.argv.slice(2));
  } catch (error) {
    console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
