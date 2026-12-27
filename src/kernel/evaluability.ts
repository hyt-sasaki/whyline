import { execFile, type SpawnSyncReturns } from "node:child_process";
import { promisify } from "node:util";
import { requireBase } from "./paths.ts";

export { requireBase };

export const CANNOT_EVALUATE = 2;
export const CANNOT_EVALUATE_PREFIX = "cannot evaluate:";

export function vetDiagnostic(result: Pick<SpawnSyncReturns<string>, "error" | "status" | "signal" | "stderr">): string | undefined {
  if (result.error) throw result.error;
  if (result.status === 0) return;
  const diagnostic = result.stderr.trim();
  if (result.status === 1 && diagnostic) return diagnostic;
  throw new Error(`cue vet: ${result.signal ?? result.status}${diagnostic ? `: ${diagnostic}` : ""}`);
}

type Ledger = { jsonld: unknown; paths: Record<string, string>; kinds: Record<string, string> };

export async function checkLedger(files: string[]): Promise<Ledger | { diagnostic: string }> {
  const cue = promisify(execFile);
  // Both commands read the same files. A ledger diagnostic takes precedence over an export failure.
  const [vet, data] = await Promise.allSettled([
    cue("cue", ["vet", "-c", ...files]),
    cue("cue", ["export", ...files, "-e", "[jsonld, paths, kinds]", "--out", "json"]),
  ]);
  if (vet.status === "rejected") {
    const { code, signal, stderr } = vet.reason;
    if (typeof code !== "number" && !signal) throw vet.reason;
    const diagnostic = vetDiagnostic({ status: code, signal, stderr });
    if (diagnostic !== undefined) return { diagnostic };
  }
  if (data.status === "rejected") throw data.reason;
  const [jsonld, paths, kinds] = JSON.parse(data.value.stdout) as [unknown, Ledger["paths"], Ledger["kinds"]];
  return { jsonld, paths, kinds };
}

export function baseFromArgs(tool: string, args: string[]): string {
  if (args.length !== 0 && (args.length !== 2 || args[0] !== "--base" || !args[1])) {
    throw new Error(`Usage: whyline ${tool} [--base <ref>]`);
  }
  return requireBase(args[1] ? [args[1]] : undefined);
}
