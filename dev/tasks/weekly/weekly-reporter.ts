import { appendFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { spec, type TestEvent } from "node:test/reporters";

export type TestTime = {
  id: [file: string, names: string[], occurrence: number];
  durationMs: number;
};

// This reporter writes its own file. Its stdout carries Node's usual display only when the command names no reporter.
const reporter = `--test-reporter=${import.meta.url} --test-reporter-destination=stdout`;

export function weeklyEnv(dir: string) {
  const original = process.env.NODE_OPTIONS ?? "";
  return {
    ...process.env, WHYLINE_WEEKLY_DIR: dir, WHYLINE_NODE_OPTIONS: original,
    NODE_OPTIONS: `${original} --import=${import.meta.url} ${reporter}`,
  };
}

// Loaded with --import only during the weekly check. Do not instrument the
// disposable projects or test runners that the tests themselves launch.
const dir = process.env.WHYLINE_WEEKLY_DIR;
if (dir) {
  const original = process.env.WHYLINE_NODE_OPTIONS ?? "";
  const command = process.argv[1] === resolve("src/main.ts") ? process.argv[2] : undefined;
  if (command === "test") {
    // src/tools/test.ts names a reporter without a destination. Node pairs them in order, so add its stdout here.
    process.env.NODE_OPTIONS = `${original} ${reporter} --test-reporter-destination=stdout`;
  } else {
    if (original) process.env.NODE_OPTIONS = original;
    else delete process.env.NODE_OPTIONS;
    delete process.env.WHYLINE_WEEKLY_DIR;
    delete process.env.WHYLINE_NODE_OPTIONS;
    if (command === "check") {
      process.on("exit", () => writeFileSync(join(dir, "whyline-ms"), String(performance.now())));
    }
  }
}

export default async function* timings(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  if (!dir) throw new Error("週次点検の記録先がありません");
  const parents: string[] = [];
  const seen = new Map<string, number>();
  const tests: TestTime[] = [];
  const display = process.execArgv.some((arg) => arg.startsWith("--test-reporter")) ? undefined : new spec();
  // start/pass/fail arrive in declaration order, even for concurrent tests.
  for await (const event of events) {
    display?.write(event);
    for (let out; (out = display?.read() as string | Buffer | null | undefined); ) yield String(out);
    const { type, data } = event;
    if (type === "test:start") parents[data.nesting] = data.name;
    if (type !== "test:pass" && type !== "test:fail") continue;
    if (data.details.type !== "test" || data.skip || data.todo) continue;
    // A shared helper can define the same test for multiple entry files.
    const entry = "entryFile" in data && typeof data.entryFile === "string" ? data.entryFile : data.file;
    if (!entry) throw new Error(`テストのファイル名がありません: ${data.name}`);
    const file = relative(process.cwd(), entry).split(sep).join("/");
    const names = [...parents.slice(0, data.nesting), data.name];
    const key = JSON.stringify([file, names]);
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    tests.push({ id: [file, names, occurrence], durationMs: data.details.duration_ms });
  }
  display?.end();
  for await (const out of display ?? []) yield String(out);
  appendFileSync(join(dir, "tests.jsonl"), JSON.stringify(tests) + "\n");
}
