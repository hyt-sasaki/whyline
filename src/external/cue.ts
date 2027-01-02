import { execFile, execFileSync, spawnSync, type ExecFileSyncOptions, type SpawnSyncReturns } from "node:child_process";
import { promisify } from "node:util";
import { CannotEvaluate, cannotStart } from "./cannot-evaluate.ts";

const output = { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 } as const;
const start = promisify(execFile);
let stop: AbortSignal | undefined;
const run = (command: "cue", args: string[], options: typeof output) => start(command, args, { ...options, signal: stop });
const vetArgs = (files: string[]) => ["vet", "-c", ...files];
const exportArgs = (files: string[], expression: string) => ["export", ...files, "-e", expression, "--out", "json"];

/** フックから使う前に呼ぶ。signal が止まると、待っている cue も止める。 */
export function tuneCueForHook(signal?: AbortSignal) {
  stop = signal;
  // Reduce worker and garbage collection overhead in the short-lived CUE processes.
  process.env.GOMAXPROCS ??= "2";
  process.env.GOGC ??= "300";
}

function diagnostic(command: string, result: Pick<SpawnSyncReturns<string>, "error" | "status" | "signal" | "stderr">) {
  if (result.error) throw cannotStart("cue", result.error);
  if (result.status === 0) return;
  const message = result.stderr.trim();
  if (result.status === 1 && message) return message;
  throw new CannotEvaluate(`cue ${command} が途中で終わりました（${result.signal ?? result.status}）。${message && `\n${message}`}`,
    "cue version で、ledger/ を書いたときと同じバージョンかを確かめ、mise install で入れ直してください。");
}

export function vetLedger(files: string[]) {
  return diagnostic("vet", spawnSync("cue", vetArgs(files), output));
}

type Ledger = { jsonld: unknown; paths: Record<string, string>; kinds: Record<string, string>; reads: Record<string, string> };

export async function checkLedger(files: string[]): Promise<Ledger | { diagnostic: string }> {
  // Both commands read the same files. A ledger diagnostic takes precedence over an export failure.
  const [vet, data] = await Promise.allSettled([
    run("cue", vetArgs(files), output),
    run("cue", exportArgs(files, "[jsonld, paths, kinds, reads]"), output),
  ]);
  if (vet.status === "rejected") {
    const { code, signal, stderr } = vet.reason as { code: unknown; signal: NodeJS.Signals | null; stderr: string };
    if (typeof code !== "number" && !signal) throw cannotStart("cue", vet.reason);
    const message = diagnostic("vet", { status: typeof code === "number" ? code : null, signal, stderr });
    if (message !== undefined) return { diagnostic: message };
  }
  if (data.status === "rejected") throw data.reason;
  const [jsonld, paths, kinds, reads] = JSON.parse(data.value.stdout) as [unknown, Ledger["paths"], Ledger["kinds"], Ledger["reads"]];
  return { jsonld, paths, kinds, reads };
}

function runCue(args: string[], options: Pick<ExecFileSyncOptions, "cwd" | "input" | "stdio">) {
  try {
    return execFileSync("cue", args, { ...output, ...options });
  } catch (error) {
    throw cannotStart("cue", error);
  }
}

// Once the ledger is valid, a failed export leaves no result to evaluate.
export function exportExpression(files: string[], expression: string, { input, cwd }: { input?: string; cwd?: string } = {}) {
  return runCue(exportArgs(input ? [...files, "-"] : files, expression), {
    cwd, input, stdio: [input ? "pipe" : "ignore", "pipe", "pipe"],
  });
}

/** CUE が、渡したファイルの誤りを知らせたか。cue がない、途中で止まったなどは含めない。 */
export const isCueDiagnostic = (error: unknown) => error instanceof Error && "status" in error && error.status === 1;

export async function exportPaths(files: string[]): Promise<Record<string, string>> {
  const { stdout } = await run("cue", exportArgs(files, "paths"), output);
  return JSON.parse(stdout) as Record<string, string>;
}

export function readToml(input: string): unknown {
  return JSON.parse(runCue(["export", "toml:", "-", "--out", "json"], {
    input, stdio: ["pipe", "pipe", "pipe"],
  }));
}

export function readYaml(file: string): Promise<unknown> {
  return run("cue", ["export", "yaml:", file, "--out", "json"], output).then(({ stdout }) => JSON.parse(stdout), (error) => {
    throw isCueDiagnostic(error) ? new Error(error.stderr.trim(), { cause: error }) : cannotStart("cue", error);
  });
}

// A diagnostic can mean the file needs other definitions from its package.
export function readCueFile(input: string): Record<string, unknown> | undefined {
  const result = spawnSync("cue", ["export", "cue:", "-", "--out", "json"], { ...output, input });
  if (diagnostic("export", result) === undefined) return JSON.parse(result.stdout) as Record<string, unknown>;
}

export function matchesPendingMarker(input: string, req: string) {
  return JSON.stringify(readCueFile(input)) === JSON.stringify({ pending: { [req]: true } });
}
