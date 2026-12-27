import { execFileSync, spawnSync, type ExecFileSyncOptions } from "node:child_process";
import { devNull } from "node:os";

type Options = Pick<ExecFileSyncOptions, "cwd" | "env" | "stdio" | "timeout" | "maxBuffer">;

export const noGitPrompt = { GIT_TERMINAL_PROMPT: "0" };
export const localGit = { GIT_CONFIG_NOSYSTEM: "1", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "file" };
export const offlineGit = { ...localGit, GIT_CONFIG_GLOBAL: devNull, GIT_ALLOW_PROTOCOL: "" };
export const headCommand = "git rev-parse HEAD";

// ファイルの中身や NUL 区切りのパスを読むときは、前後の空白も残す。
export function gitOutput(args: string[], options: Options = {}) {
  return execFileSync("git", args, { ...options, encoding: "utf8" });
}

export function git(cwd: string, ...args: string[]): string {
  return gitOutput(args, { cwd, timeout: 15_000 }).trim();
}

export function extractArchive(commit: string, paths: string[], destination: string, options: Options = {}) {
  const input = execFileSync("git", ["archive", commit, ...paths], { maxBuffer: 32 * 1024 * 1024, ...options });
  const { env, timeout, maxBuffer } = options;
  execFileSync("tar", ["-xf", "-"], { cwd: destination, env, timeout, maxBuffer, input });
}

// 呼び出し側で違いを確認済みなので、終了 1 のときだけ差分を返す。
export function diffFiles(cwd: string, env: NodeJS.ProcessEnv, before: string, after: string) {
  const result = spawnSync("git", [
    "diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv", "--text", "-U0", "--", before, after,
  ], { cwd, env, encoding: "utf8" });
  if (result.status !== 1) throw result.error ?? new Error(result.stderr);
  return result.stdout;
}
