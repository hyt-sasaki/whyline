import { execFileSync } from "node:child_process";
import { join } from "node:path";

export function git(args: string[], options: { cwd?: string; input?: string; env?: NodeJS.ProcessEnv } = {}): string {
  try {
    return execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: "pipe", ...options });
  } catch (error) {
    const { stderr } = error as { stderr?: string };
    throw new Error(`git ${args[0]} が失敗しました: ${stderr?.trim() || String(error)}`);
  }
}

/** 比べる 2 つのコミット。変更前は、2 つのコミットが分かれた所に直す。 */
export function commits(before: string, after: string): { root: string; commits: [before: string, after: string] } {
  const resolve = (ref: string) => git(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]).trim();
  const head = resolve(after);
  let base: string;
  try {
    base = git(["merge-base", resolve(before), head]).trim();
  } catch {
    throw new Error(`${before} と ${after} が分かれた所が見つかりません。履歴の一部だけを取ったリポジトリなら、git fetch --unshallow で残りを取ってください`);
  }
  return { root: git(["rev-parse", "--show-toplevel"]).trim(), commits: [base, head] };
}

/** コミットにあるファイルの一覧。 */
export function filesOf(root: string, commit: string): string[] {
  return git(["ls-tree", "-r", "-z", "--name-only", "--full-tree", commit], { cwd: root }).split("\0").filter(Boolean);
}

/** コミットのファイルを dir に取り出す。呼んだリポジトリの index を変えないよう、一時の index を使う。 */
export function extract(root: string, commit: string, files: string[], dir: string): void {
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, ".git-index") };
  git(["read-tree", commit], { cwd: root, env });
  git(["checkout-index", "-z", "--stdin", `--prefix=${dir}/`], { cwd: root, env, input: files.join("\0") });
}
