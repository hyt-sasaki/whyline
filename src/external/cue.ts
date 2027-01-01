import { execFile, execFileSync, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { promisify } from "node:util";

const output = { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 } as const;
const run = promisify(execFile);
const vetArgs = (files: string[]) => ["vet", "-c", ...files];
const exportArgs = (files: string[], expression: string) => ["export", ...files, "-e", expression, "--out", "json"];

export function tuneCueForHook() {
  // Reduce worker and garbage collection overhead in the short-lived CUE processes.
  process.env.GOMAXPROCS ??= "2";
  process.env.GOGC ??= "300";
}

function diagnostic(command: string, result: Pick<SpawnSyncReturns<string>, "error" | "status" | "signal" | "stderr">) {
  if (result.error) throw result.error;
  if (result.status === 0) return;
  const message = result.stderr.trim();
  if (result.status === 1 && message) return message;
  throw new Error(`cue ${command}: ${result.signal ?? result.status}${message ? `: ${message}` : ""}`);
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
    const { code, signal, stderr } = vet.reason;
    if (typeof code !== "number" && !signal) throw vet.reason;
    const message = diagnostic("vet", { status: code, signal, stderr });
    if (message !== undefined) return { diagnostic: message };
  }
  if (data.status === "rejected") throw data.reason;
  const [jsonld, paths, kinds, reads] = JSON.parse(data.value.stdout) as [unknown, Ledger["paths"], Ledger["kinds"], Ledger["reads"]];
  return { jsonld, paths, kinds, reads };
}

// Once the ledger is valid, a failed export leaves no result to evaluate.
export function exportExpression(files: string[], expression: string, { input, cwd }: { input?: string; cwd?: string } = {}) {
  return execFileSync("cue", exportArgs(input ? [...files, "-"] : files, expression), {
    ...output, cwd, input, stdio: [input ? "pipe" : "ignore", "pipe", "pipe"],
  });
}

/** CUE が、渡したファイルの誤りを知らせたか。cue がない、途中で止まったなどは含めない。 */
export const isCueDiagnostic = (error: unknown) => error instanceof Error && "status" in error && error.status === 1;

export async function exportPaths(files: string[]): Promise<Record<string, string>> {
  const { stdout } = await run("cue", exportArgs(files, "paths"), output);
  return JSON.parse(stdout);
}

export function readToml(input: string): unknown {
  return JSON.parse(execFileSync("cue", ["export", "toml:", "-", "--out", "json"], {
    ...output, input, stdio: ["pipe", "pipe", "pipe"],
  }));
}

// A diagnostic can mean the file needs other definitions from its package.
export function readCueFile(input: string): Record<string, unknown> | undefined {
  const result = spawnSync("cue", ["export", "cue:", "-", "--out", "json"], { ...output, input });
  if (diagnostic("export", result) === undefined) return JSON.parse(result.stdout);
}

export function matchesPendingMarker(input: string, req: string) {
  return JSON.stringify(readCueFile(input)) === JSON.stringify({ pending: { [req]: true } });
}
