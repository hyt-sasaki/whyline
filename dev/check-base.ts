import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", timeout: 15_000 }).trim();
}

export function baseCommit(cwd: string): string {
  if (process.env.GITHUB_EVENT_NAME === "pull_request") {
    const path = process.env.GITHUB_EVENT_PATH;
    if (!path) throw new Error("PR イベントを読めません。");
    const event: unknown = JSON.parse(readFileSync(path, "utf8"));
    const base = object(event) && object(event.pull_request) && event.pull_request.base;
    const sha = object(base) ? base.sha : undefined;
    if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha)) throw new Error("PR の基点の SHA がありません。");
    return git(cwd, "rev-parse", "--verify", sha + "^{commit}");
  }
  const remote = git(cwd, "for-each-ref", "--format=%(refname)", "refs/remotes/origin/main");
  return git(cwd, "merge-base", "HEAD", remote || "refs/heads/main");
}
