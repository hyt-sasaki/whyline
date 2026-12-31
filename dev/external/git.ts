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

export function mergeBase(base: string, head: string, options: Options = {}) {
  return gitOutput(["merge-base", base, head], options).trim();
}

function fileList(args: string[], options: Options) {
  return gitOutput(args, options).split("\0").filter(Boolean);
}

export function filesAt(options: Options, commit?: string, ...paths: string[]) {
  const args = commit ? ["ls-tree", "-r", "--name-only", "-z", commit] : ["ls-files", "-co", "--exclude-standard", "-z"];
  return fileList([...args, "--", ...paths], options);
}

/** コミットにある通常のファイルを、パスから中身の ID への対応で返す。 */
export function blobsAt(options: Options, commit: string, ...paths: string[]) {
  return new Map(fileList(["ls-tree", "-rz", commit, "--", ...paths], options).flatMap(entry => {
    const [, blob, path] = /^100(?:644|755) blob ([0-9a-f]+)\t(.+)$/s.exec(entry) ?? [];
    return path ? [[path, blob] as const] : [];
  }));
}

type FileChange = { before: boolean; after: boolean } | { unsupported: string };

export function changedFiles(options: Options, base: string, head?: string) {
  const files = fileList(["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=none", "--name-status", "-z",
    base, ...(head ? [head] : []), "--"], options);
  const changes = new Map<string, FileChange>();
  for (let i = 0; i < files.length; i += 2) {
    const status = files[i];
    changes.set(files[i + 1], /^[ADM]$/.test(status)
      ? { before: status !== "A", after: status !== "D" } : { unsupported: status });
  }
  if (!head) {
    for (const path of fileList(["ls-files", "--others", "--exclude-standard", "-z"], options)) {
      // A deletion in the index can have a replacement in the working tree.
      changes.set(path, { before: changes.has(path), after: true });
    }
  }
  return changes;
}
