import { spawnSync, type SpawnSyncReturns } from "node:child_process";

export const CANNOT_EVALUATE = 2;
export const CANNOT_EVALUATE_PREFIX = "cannot evaluate:";

export function vetDiagnostic(result: SpawnSyncReturns<string>): string | undefined {
  if (result.error) throw result.error;
  if (result.status === 0) return;
  const diagnostic = result.stderr.trim();
  if (result.status === 1 && diagnostic) return diagnostic;
  throw new Error(`cue vet: ${result.signal ?? result.status}${diagnostic ? `: ${diagnostic}` : ""}`);
}

export function requireBase(refs: string[]): string {
  for (const ref of refs) {
    const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], { encoding: "utf8" });
    if (result.error) throw result.error;
    if (result.status === 0) return result.stdout.trim();
    if (result.status !== 1) throw new Error(result.stderr.trim() || "git rev-parse failed");
  }
  throw new Error(`git base not found: ${refs.join(", ")}`);
}

export function baseFromArgs(tool: string, args: string[]): string {
  if (args.length !== 0 && (args.length !== 2 || args[0] !== "--base" || !args[1])) {
    throw new Error(`Usage: whyline ${tool} [--base <ref>]`);
  }
  return requireBase(args[1] ? [args[1]] : ["refs/remotes/origin/main", "refs/heads/main"]);
}
