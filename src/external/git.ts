import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CannotEvaluate, cannotStart } from "./cannot-evaluate.ts";

const output = { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 } as const;

const fsck = "git fsck を実行して、リポジトリが壊れていないか確かめてください。";

export function disableLazyFetch() {
  process.env.GIT_NO_LAZY_FETCH = "1"; // A hook must stay offline even in a partial clone.
}

const run = (command: string, args: string[]) => execFileSync(command, args, {
  ...output, stdio: ["ignore", "pipe", "pipe"],
});

export const git = (...args: string[]) => run("git", args);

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

/** args で git に尋ね、答えを返す。終了コード 1（ない、違う）なら undefined。 */
function ask(args: string[], next: string) {
  const result = spawnSync("git", args, output);
  if (result.error) throw cannotStart("git", result.error);
  if (result.status === 0) return result.stdout;
  if (result.status !== 1) throw new CannotEvaluate(`比べる元のコミットを読めません。\n${result.stderr.trim()}`, next);
}

const commitOf = (ref: string, next: string) => ask(["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], next)?.trim();

function firstCommit(refs: string[], next: string) {
  for (const ref of refs) {
    const commit = commitOf(ref, next);
    if (commit) return commit;
  }
  throw new CannotEvaluate(`比べる元のコミットがありません: ${refs.join("、")}`, next);
}

/** main の先頭のコミット。 */
export const requireMain = () => firstCommit(["refs/remotes/origin/main", "refs/heads/main"],
  "main に最初のコミットを作ってください。main のほかと比べるなら、whyline check か whyline route に --base <ブランチかコミット> を付けてください。");

/** 比べる元のコミット。chosen がなければ、積んだ PR では下のブランチ、ほかでは main の先頭。 */
export function requireBase(chosen?: string) {
  if (chosen) return firstCommit([chosen], "git branch -a で名前を確かめ、--base <ブランチかコミット> を付け直してください。");
  const main = requireMain();
  const lower = lowerBranch();
  return lower && ask(["merge-base", "--is-ancestor", lower, main], fsck) === undefined ? lower : main;
}

/** いまのブランチの設定 whylineBase に書いた、下のブランチの先頭のコミット。なければ undefined。 */
function lowerBranch() {
  const next = "git config --list で設定を確かめてください。";
  // ほとんどのリポジトリには設定がない。git を 1 回だけ動かして、すぐに戻る。
  const settings = ask(["config", "--null", "--get-regexp", String.raw`^branch\..*\.whylinebase$`], next);
  if (!settings) return;
  const branch = ask(["symbolic-ref", "--quiet", "HEAD"], next)?.trim().replace("refs/heads/", "");
  const name = nulList(settings).findLast((entry) => entry.startsWith(`branch.${branch}.whylinebase\n`))?.split("\n")[1];
  return name && commitOf(`refs/heads/${name}`, next);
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

/**
 * コミットのファイルを、一時的なフォルダーに取り出して読む。無視されるファイルも、コミットしたファイルより先に読まれることがあるので、いまのフォルダーでは読まない。
 * 途中で止められると後始末ができないので、リポジトリに記録が残る git worktree は使わない。
 */
export function withFilesAt<T>(ref: string, read: (dir: string) => T) {
  const dir = join(tmpdir(), `whyline-resolve-${randomUUID()}`);
  // フックの Node は書き込めないので、フォルダーもシェルで作って消す。core.splitIndex は、index の一部をリポジトリに書く。
  const script = `mkdir "$1" "$1/files" && GIT_INDEX_FILE="$1/index" exec git -c core.hooksPath=/dev/null -c core.splitIndex=false -c core.fsmonitor=false \\
    --work-tree="$1/files" read-tree -m -u --no-sparse-checkout --no-recurse-submodules "$2"`;
  try {
    run("/bin/sh", ["-c", script, "whyline", dir, ref]);
    return read(join(dir, "files"));
  } finally {
    run("rm", ["-rf", "--", dir]);
  }
}

// Node's stdin is a socket. Give the reader a real pipe for the archive and keep its original stdin for JSON.
// Names in the archive start inside the folder. Git can only do that from the top of the repository.
export function runWithArchive(ref: string, folder: string, command: string[], input: string) {
  const [prefix, top] = git("rev-parse", "--show-prefix", "--show-cdup").split("\n");
  const script = `top=$1 tree=$2; shift 2
    { git -C "$top" archive --format=tar.gz "$tree" | "$@" /dev/fd/3 3<&0 <&4; } 4<&0`;
  return spawnSync("/bin/sh", ["-c", script, "whyline", top, `${ref}:${prefix}${folder}`, ...command], { ...output, input });
}

type TreeFile = { path: string; oid: string; type: "file" | "other" };
const fileTypes: Record<string, TreeFile["type"]> = { 100644: "file", 100755: "file" };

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
