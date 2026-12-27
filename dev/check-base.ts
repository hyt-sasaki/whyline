import { execFileSync } from "node:child_process";

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", timeout: 15_000 }).trim();
}

export function baseCommit(cwd: string): string {
  const base = process.env.CHECK_BASE;
  if (base) {
    try {
      return git(cwd, "rev-parse", "--verify", "--quiet", "--end-of-options", base + "^{commit}");
    } catch (error) {
      if (error instanceof Error && "status" in error && error.status === 1) throw new Error("PR の基点の SHA がありません。");
      throw error;
    }
  }
  const remote = git(cwd, "for-each-ref", "--format=%(refname)", "refs/remotes/origin/main");
  return git(cwd, "merge-base", "HEAD", remote || "refs/heads/main");
}
