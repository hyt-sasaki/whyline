import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";

const output = { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 } as const;

export function disableLazyFetch() {
  process.env.GIT_NO_LAZY_FETCH = "1"; // A hook must stay offline even in a partial clone.
}

export const git = (...args: string[]) => execFileSync("git", args, {
  ...output, stdio: ["ignore", "pipe", "pipe"],
});
export const nulList = (value: string) => value.split("\0").filter(Boolean);

export function requireBase(refs = ["refs/remotes/origin/main", "refs/heads/main"]) {
  for (const ref of refs) {
    const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], output);
    if (result.error) throw result.error;
    if (result.status === 0) return result.stdout.trim();
    if (result.status !== 1) throw new Error(result.stderr.trim() || "git rev-parse failed");
  }
  throw new Error(`git base not found: ${refs.join(", ")}`);
}

// The installed hook enters its own project before starting either the guard
// or the CLI. A Git alias in a submodule can still point Git at the submodule.
export function useHookProject() {
  if (process.env.WHYLINE_GUARD_PROJECT !== process.cwd()) return;
  delete process.env.WHYLINE_GUARD_PROJECT;
  delete process.env.GIT_DIR;
  delete process.env.GIT_WORK_TREE;
}

export function repositoryRoot() {
  useHookProject();
  const root = spawnSync("git", ["rev-parse", "--show-toplevel"], output);
  return root.status === 0 ? root.stdout.replace(/\n$/, "") : process.cwd();
}

// Node's stdin is a socket. Give the reader a real pipe for the archive and keep its original stdin for JSON.
export function runWithArchive(ref: string, pattern: string, command: string[], input: string) {
  const script = `ref=$1 pattern=$2; shift 2
    { git archive --format=tar.gz "$ref" -- "$pattern" | "$@" /dev/fd/3 3<&0 <&4; } 4<&0`;
  return spawnSync("/bin/sh", ["-c", script, "whyline", ref, pattern, ...command], { ...output, input });
}

export async function streamDiff(args: string[], read: (chunk: string) => void) {
  const patch = spawn("git", args, { stdio: ["ignore", "pipe", "inherit"] });
  patch.stdout.setEncoding("latin1").on("data", read);
  if ((await once(patch, "close"))[0] !== 0) throw new Error("実装の差分を取得できません。");
}
