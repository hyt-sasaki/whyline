import { execFile, type ExecFileOptionsWithStringEncoding } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import type { TestEvent } from "node:test/reporters";
import { ledgerViolations, reportChecks, type CheckEntry } from "../kernel/check-output.ts";
import { PENDING_DIR, pendingMarker } from "../kernel/paths.ts";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";
import type { TestReport } from "../kernel/test-report.ts";

export const meta = { name: "test", category: "glue" } as const satisfies ToolMeta;

// As a Node test reporter, keep test output separate from whyline's JSON lines.
export default async function* testReport(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  let skippedSuite = false;
  for await (const { type, data } of events) {
    // A skipped suite counts as zero tests. Still require a per-file summary to rule out early exits.
    if (type === "test:summary" && data.file !== undefined && (data.counts.tests > 0 || skippedSuite)) {
      yield JSON.stringify({ file: data.file } satisfies TestReport) + "\n";
    }
    // Node can report an empty string as the reason.
    if ((type === "test:pass" || type === "test:fail") && (data.skip !== undefined || data.todo !== undefined)) {
      if (data.details.type === "suite") skippedSuite = true;
      yield JSON.stringify({ name: data.name, result: data.skip !== undefined ? "skip" : "todo" }) + "\n";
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

function runNode(label: string, args: string[], options: ExecFileOptionsWithStringEncoding = {}) {
  return new Promise<{ status: number; stdout: string; stderr: string }>((resolve, reject) => {
    execFile(process.execPath, args, options, (error, stdout, stderr) => {
      // A nonzero exit still carries test results or compiler diagnostics.
      const status = error ? error.code : 0;
      if (error?.signal) reject(new Error(`${label}が終了しませんでした: ${error.signal}`));
      else if (typeof status !== "number") reject(error);
      else resolve({ status, stdout, stderr });
    });
  });
}

async function typeCheck(file: string, kit: string): Promise<string | undefined> {
  const project = process.cwd();
  // The project's compiler takes precedence for installed kits; the kit checkout has its own compiler.
  const local = join(project, "node_modules/typescript/bin/tsc");
  const compiler = existsSync(local) ? local : join(kit, "node_modules/typescript/bin/tsc");
  if (!existsSync(compiler)) throw new Error("実装待ちのテストの型検査には TypeScript が必要です。npm i -D typescript @types/node を実行してください");
  // Use an isolated config so TypeScript 7 checks this file regardless of the project's include list.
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
    const result = await runNode("型検査", [compiler, "--project", config]);
    if (result.status !== 0) {
      const diagnostic = (result.stdout + result.stderr).trim();
      if (!/\berror TS\d+:/.test(diagnostic)) throw new Error(`型検査を実行できません: ${diagnostic || result.status}`);
      return diagnostic;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function execute(file: string) {
  // An acceptance test can invoke whyline test in a fixture; start a new Node test runner.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = await runNode("受け入れテスト", [
    "--test", "--test-reporter", import.meta.url, file,
  ], { env, maxBuffer: 8 * 1024 * 1024 });
  const reports = result.stdout.trim().split("\n").filter(Boolean)
    .map((line) => JSON.parse(line) as TestReport);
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
  const files = acceptanceTests(root);
  async function runFile({ path: file, req }: typeof files[number]) {
    const entries: CheckEntry[] = [];
    const id = req ?? basename(file);
    const waiting = req !== undefined && pending.has(req);
    const typeError = waiting ? await typeCheck(file, kit) : undefined;
    const { finished, outcomes } = await execute(file);
    const name = finished ? basename(file) : relative(root, file);
    const row = (message: string, fix: string, verdict: CheckEntry["verdict"] = "violation") => {
      entries.push({ id, rule: "REQ-8nye", verdict, message: `${name}: ${message}`, fix });
    };
    if (typeError !== undefined) row(`型検査に失敗しました: ${typeError}`, "受け入れテストの型の誤りを直してください");
    const interrupted = !finished && !outcomes.some(({ result }) => result === "error");
    if (interrupted) {
      entries.push({
        id, rule: "REQ-29tc", verdict: "violation",
        message: `${name}: 受け入れテストが最後まで動いたことを確認できませんでした`,
        fix: `${name} にテストを 1 件以上書き、途中で終了しないように直してください`,
      });
    } else if (waiting && outcomes.length === 0) {
      row("実際に失敗するテストがありません", "実装待ちの振る舞いを確かめるテストを実行してください");
    }
    for (const outcome of outcomes) {
      if (outcome.result === "skip" || outcome.result === "todo") {
        entries.push({
          id, rule: "SPEC-v6tn", verdict: "violation",
          message: `${name}: テスト「${outcome.name}」が ${outcome.result} になっています`,
          fix: `${outcome.result} を外し、テストが動く環境で whyline test を実行してください。未実装なら ${PENDING_DIR} に実装待ちの印を付けてください`,
        });
      } else if (interrupted) {
        continue;
      } else if (outcome.result === "pass") {
        if (waiting) row(`実装待ちのテスト「${outcome.name}」が通りました`, `実装済みなら ${pendingMarker(id).path} を削除し、未実装ならテストを直してください`);
      } else if (outcome.result === "fail" && waiting && typeError === undefined) {
        row(`実装待ちのテスト「${outcome.name}」が失敗しました: ${outcome.detail}`, "実装でテストを通し、実装待ちの印を外してください", "pending");
      } else if (outcome.result === "error" || !waiting) {
        const marker = req === undefined ? undefined : pendingMarker(req);
        const fix = outcome.result === "fail" && marker
          ? `${req} の振る舞いをまだ実装していなければ、${marker.path} に${marker.lines.map(line => `「${line}」`).join("と")}の ${marker.lines.length} 行を書き、実装待ちにしてください。実装済みなら印は置かず、失敗の原因を直してください`
          : "テストの失敗を確認し、原因を直してください";
        row(`テスト「${outcome.name}」が失敗しました: ${outcome.detail}`, fix);
      }
    }
    return entries;
  }

  // Share one iterator and keep each file's place in the sorted list.
  const queue = files.entries();
  const results: CheckEntry[][] = [];
  const concurrency = Math.min(availableParallelism(), files.length);
  const workers = await Promise.allSettled(Array.from({ length: concurrency }, async () => {
    for (const [index, file] of queue) results[index] = await runFile(file);
  }));
  for (const worker of workers) if (worker.status === "rejected") throw worker.reason;
  return reportChecks(results.flat(), 0);
}

if (import.meta.main) {
  try {
    process.exitCode = await test(process.argv.slice(2));
  } catch (error) {
    console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
