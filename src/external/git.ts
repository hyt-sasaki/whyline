import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { CannotEvaluate, cannotStart } from "./cannot-evaluate.ts";

const output = { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 } as const;

const fsck = "git fsck を実行して、リポジトリが壊れていないか確かめてください。";

export function disableLazyFetch() {
  process.env.GIT_NO_LAZY_FETCH = "1"; // A hook must stay offline even in a partial clone.
}

export const git = (...args: string[]) => execFileSync("git", args, {
  ...output, stdio: ["ignore", "pipe", "pipe"],
});

// Use only ls-tree's object IDs on stdin. Paths and blob contents can both contain newlines.
git.readBlobs = (ref: string, files: [path: string, oid: string][]) => {
  const blobs = new Map<string, Buffer>();
  function read(batch: typeof files) {
    const ids = batch.map(([, oid]) => oid);
    if (ids.some(id => !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id))) {
      throw new CannotEvaluate(`git ls-tree: ${ref} のオブジェクト ID が正しくありません。`, fsck);
    }
    // Keep the old per-file limit, including room for the header and final LF.
    const maxBuffer = output.maxBuffer + `${ids[0]} blob ${output.maxBuffer}\n\n`.length;
    const { stdout, stderr, status, signal, error } = spawnSync("git", ["cat-file", "--batch"], {
      input: ids.join("\n") + "\n", maxBuffer,
    });
    if (error) {
      if (batch.length === 1 || !("code" in error) || error.code !== "ENOBUFS") throw cannotStart("git", error);
      const half = Math.floor(batch.length / 2);
      read(batch.slice(0, half));
      read(batch.slice(half));
      return;
    }
    if (status !== 0) throw new CannotEvaluate(stderr.toString().trim() || `git cat-file --batch: ${signal ?? status}`, fsck);

    let offset = 0;
    for (const [path, oid] of batch) {
      const lf = stdout.indexOf("\n", offset);
      const header = /^([0-9a-f]+) blob (0|[1-9]\d*)$/.exec(stdout.toString("utf8", offset, lf));
      const size = Number(header?.[2]);
      const end = lf + 1 + size;
      if (!header || header[1] !== oid || size > output.maxBuffer || stdout[end] !== 0x0a) {
        throw new CannotEvaluate(`git cat-file --batch: ${ref}:${path} の内容を取得できません。`, fsck);
      }
      blobs.set(path, stdout.subarray(lf + 1, end));
      offset = end + 1;
    }
    if (offset !== stdout.length) throw new CannotEvaluate(`git cat-file --batch: ${ref} の応答が余分です。`, fsck);
  }
  if (files.length) read(files);
  return blobs;
};

const nulList = (value: string) => value.split("\0").filter(Boolean);

export function requireBase(chosen?: string) {
  const refs = chosen ? [chosen] : ["refs/remotes/origin/main", "refs/heads/main"];
  const next = chosen ? "git branch -a で名前を確かめ、--base <ブランチかコミット> を付け直してください。"
    : "main に最初のコミットを作ってください。main のほかと比べるなら、whyline check か whyline route に --base <ブランチかコミット> を付けてください。";
  for (const ref of refs) {
    const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], output);
    if (result.error) throw cannotStart("git", result.error);
    if (result.status === 0) return result.stdout.trim();
    if (result.status !== 1) throw new CannotEvaluate(`比べる元のコミットを読めません。\n${result.stderr.trim()}`, next);
  }
  throw new CannotEvaluate(`比べる元のコミットがありません: ${refs.join("、")}`, next);
}

// The installed hook enters its own project before starting either the guard
// or the CLI. A Git alias in a submodule can still point Git at the submodule.
export function useHookProject() {
  if (process.env.WHYLINE_GUARD_PROJECT !== process.cwd()) return;
  delete process.env.WHYLINE_GUARD_PROJECT;
  leaveHookRepository();
}

/** これから動かす git に、環境変数が指すリポジトリではなく、動かすフォルダーのリポジトリを使わせる。 */
export function leaveHookRepository() {
  delete process.env.GIT_DIR;
  delete process.env.GIT_WORK_TREE;
}

export function repositoryRoot() {
  useHookProject();
  const root = spawnSync("git", ["rev-parse", "--show-toplevel"], output);
  return root.status === 0 ? root.stdout.replace(/\n$/, "") : process.cwd();
}

// Node's stdin is a socket. Give the reader a real pipe for the archive and keep its original stdin for JSON.
// Names in the archive start inside the folder. Git can only do that from the top of the repository.
export function runWithArchive(ref: string, folder: string, command: string[], input: string) {
  const [prefix, top] = git("rev-parse", "--show-prefix", "--show-cdup").split("\n");
  const script = `top=$1 tree=$2; shift 2
    { git -C "$top" archive --format=tar.gz "$tree" | "$@" /dev/fd/3 3<&0 <&4; } 4<&0`;
  return spawnSync("/bin/sh", ["-c", script, "whyline", top, `${ref}:${prefix}${folder}`, ...command], { ...output, input });
}

type TreeFile = { path: string; oid: string; type: "file" | "gitlink" | "other" };
const fileTypes: Record<string, TreeFile["type"]> = { 100644: "file", 100755: "file", 160000: "gitlink" };

// Custom %(path) can quote non-ASCII names even with -z. The default format preserves them.
export function filesAt(ref: string, ...paths: string[]): TreeFile[] {
  return nulList(git("ls-tree", "-rz", ref, "--", ...paths)).map((entry) => {
    const tab = entry.indexOf("\t");
    const [mode, , oid] = entry.slice(0, tab).split(" ");
    return { path: entry.slice(tab + 1), oid, type: fileTypes[mode] ?? "other" };
  });
}

// git merge-base prints nothing when the histories share no commit, as in a shallow clone.
function forkOf(base: string, head: string) {
  try {
    return git("merge-base", base, head).trim();
  } catch (error) {
    throw new CannotEvaluate(`比べる元のコミット ${base} と HEAD に、共通のコミットが見つかりません。`,
      "git fetch --unshallow で履歴を取り寄せるか、HEAD と履歴がつながる別のブランチを --base に付けてください。", { cause: error });
  }
}

// Git names changes from the top of the repository, but the ledger names paths from the current folder.
function fromTop<T>(changes: T[]): T[] {
  const folder = changes.length ? currentFolder() : "";
  if (folder) throw new CannotEvaluate(`Git のリポジトリの最上位ではなく、下のフォルダー ${folder} で動いているので、変更したファイルを分類（ledger/paths.cue）と照らし合わせられません。`,
    "ledger/ をリポジトリの最上位に置き、最上位で whyline を実行してください。");
  return changes;
}

export function changedSince(base: string) {
  const head = git("rev-parse", "HEAD").trim();
  const fork = forkOf(base, head);
  const diff = nulList(git("diff", "--name-status", "--no-renames", "--ignore-submodules=none", "-z", fork, head, "--"));
  const changes: { path: string; deleted: boolean }[] = [];
  for (let i = 0; i < diff.length; i += 2) changes.push({ path: diff[i + 1], deleted: diff[i] === "D" });
  return { fork, head, changes: fromTop(changes) };
}

export function uncommittedChanges() {
  return fromTop(nulList(git("--no-optional-locks", "status", "--porcelain=v1", "--no-renames", "--ignore-submodules=none", "-uall", "-z"))
    .map((entry) => ({ path: entry.slice(3), deleted: [" D", "D "].includes(entry.slice(0, 2)) })));
}

/** このリポジトリの worktree の場所。最初のフォルダーも含み、bare は除く。Git のリポジトリの外では、1 つもない。 */
export function worktrees() {
  const { status, signal, stdout, stderr, error } = spawnSync("git", ["worktree", "list", "--porcelain", "-z"],
    { ...output, env: { ...process.env, LC_ALL: "C" } });
  if (error) throw cannotStart("git", error);
  // リポジトリがないときだけに当たる。.git が壊れたときの文は Git のバージョンで違うが、どれも「(or any 」は付かない。
  if (stderr.startsWith("fatal: not a git repository (or any ")) return [];
  if (status !== 0) throw new CannotEvaluate(`worktree の一覧を読めません。\n${stderr.trim() || signal}`, fsck);
  return stdout.split("\0\0").map((entry) => entry.split("\0"))
    .filter((lines) => lines[0].startsWith("worktree ") && !lines.includes("bare")).map(([line]) => line.slice("worktree ".length));
}

/** folder の中のファイルが、さらに中にある別の worktree、サブモジュール、リポジトリのどれかに入っているか。 */
export function nestedRepository(folder: string, file: string) {
  for (let dir = dirname(file); dir !== folder; dir = dirname(dir)) if (existsSync(join(dir, ".git"))) return true;
  return false;
}

/** リポジトリの最上位から見た、いまのフォルダー。最上位なら空文字。 */
export const currentFolder = () => git("rev-parse", "--show-prefix").replace(/\n$/, "");

// git diff leaves out new files that are not committed yet. Names are relative to the current folder.
export function changedNames(fork: string, folder: string) {
  return [...nulList(git("diff", "--relative", "--name-only", "--no-renames", "-z", fork, "--", folder)),
    ...nulList(git("ls-files", "--others", "-z", "--", folder))];
}

const diffOptions = ["--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules=none"];

// An exact move is left out. A binary file has no line counts.
export function changedLines(fork: string) {
  const stats = nulList(git("diff", ...diffOptions, "--find-renames=100%", "--numstat", "-z", fork, "HEAD", "--"));
  const files: { path: string; lines?: { added: number; deleted: number } }[] = [];
  for (let i = 0; i < stats.length; i++) {
    const [, plus, minus, path] = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(stats[i])!;
    if (!path) { i += 2; continue; } // -z emits a separate old and new name for renames.
    files.push({ path, lines: plus === "-" || minus === "-" ? undefined : { added: Number(plus), deleted: Number(minus) } });
  }
  return files;
}

// Stream raw bytes so a long line cannot overflow a buffer. Distinct indicators exclude ---/+++ headers.
export async function changedBytes(fork: string, filter: string, names: string[]) {
  const bytes = { added: 0, deleted: 0 };
  let start = true;
  let side: keyof typeof bytes | undefined;
  const patch = spawn("git", [
    "--literal-pathspecs", "diff", ...diffOptions, "--no-renames", "--unified=0", "--diff-filter=" + filter,
    "--output-indicator-new=>", "--output-indicator-old=<", fork, "HEAD", "--", ...names,
  ], { stdio: ["ignore", "pipe", "inherit"] });
  patch.stdout.setEncoding("latin1").on("data", (chunk: string) => {
    for (const byte of chunk) {
      if (start) {
        if (byte === "\\" && side) bytes[side]--; // Git inserted a newline before its missing-LF notice.
        side = byte === ">" ? "added" : byte === "<" ? "deleted" : undefined;
      } else if (side) bytes[side]++;
      start = byte === "\n";
    }
  });
  if ((await once(patch, "close"))[0] !== 0) throw new CannotEvaluate("実装の差分を取得できません。", fsck);
  return bytes;
}
