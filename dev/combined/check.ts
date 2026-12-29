import { mkdirSync, mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitOutput, localGit, noGitPrompt, offlineGit } from "../external/git.ts";
import { checkCopy, copyEnvironment } from "../external/mise.ts";
import { base, validId } from "../roadmap/roadmap.ts";
import { order, search, type Pull } from "./search.ts";

const options = { timeout: 60_000, stdio: "pipe", maxBuffer: 16 << 20 } as const;

// 浅い clone では、指定したコミットがすべてあっても親をたどれないことがある。
function hasHistory(ids: string[], env: NodeJS.ProcessEnv) {
  const read = { ...options, env: { ...env, ...offlineGit } };
  try {
    if (gitOutput(["rev-parse", "--is-shallow-repository"], read).trim() !== "false") return false;
    gitOutput(["rev-list", "--no-walk", ...ids], read);
    return true;
  } catch {
    return false;
  }
}

// 手元で履歴をそろえられない場合だけ、固定したコミットを GitHub から取得する。
function prepare(store: string, main: string, pulls: Pull[]) {
  const ids = [main, ...pulls.map(p => p.head)];
  const env = { ...copyEnvironment(store), ...noGitPrompt };
  const git = (...args: string[]) => gitOutput(args, { ...options, cwd: store, env: { ...env, ...offlineGit } });
  git("init", "--bare", "--quiet", "--template=", "-b", "main");
  const source = hasHistory(ids, env) ? process.cwd() : base + ".git";
  const refs = [main + ":refs/heads/main", ...pulls.map(p => p.head + ":refs/heads/pr-" + p.number)];
  gitOutput(["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", source, ...refs],
    { ...options, cwd: store, env });
  // 本文に書かれていない場合も、head に含まれる別の PR を外して単独とは判定できない。
  return order(pulls.map(p => {
    const commits = new Set(git("rev-list", p.head, "^" + main).trim().split("\n"));
    if (!commits.has(p.head)) throw new Error(`#${p.number} は main に含まれています。PR を取り直してください。`);
    const parents = pulls.filter(other => other !== p && commits.has(other.head)).map(other => other.number);
    const before = [...new Set([...p.before, ...parents])].sort((a, b) => a - b);
    return { number: p.number, head: p.head, before };
  }));
}

// 試す組ごとに独立した Git を作る。元の作業ツリー、設定、リモート、オブジェクトは共有しない。
function trial(store: string, main: string, pulls: Pull[], task?: string) {
  const start = Date.now();
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-combined-"));
  const home = join(dir.path, "home");
  const cwd = join(dir.path, "repo");
  mkdirSync(home);
  mkdirSync(cwd);
  const env = { ...copyEnvironment(home), ...localGit, ...noGitPrompt };
  const git = (...args: string[]) => gitOutput(args, { ...options, cwd, env });
  git("init", "--quiet", "--template=", "-b", "main");
  git("fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", store,
    main + ":refs/remotes/origin/main", ...pulls.map(p => p.head));
  git("switch", "--quiet", "--detach", main);
  for (const pull of pulls) {
    try {
      git("-c", "user.name=whyline", "-c", "user.email=combined@example.invalid",
        "merge", "--quiet", "--no-ff", "--no-edit", "--no-gpg-sign", pull.head);
    } catch (error) {
      if (!git("ls-files", "--unmerged")) throw error;
      return { conflict: pull.number, mergeMs: Date.now() - start };
    }
  }
  // 1 本の差分に対する規則は各 PR の CI で確認済み。ここではマージ後の main として検査する。
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const tree = git("rev-parse", "HEAD^{tree}").trim();
  return { tree, mergeMs: Date.now() - start, ...checkCopy(cwd, home, task) };
}

export function combine(main: string, pulls: Pull[]) {
  const validCommit = (id: unknown) => typeof id === "string" && /^[0-9a-f]{40}$/.test(id);
  if (!validCommit(main)) throw new Error("main にコミットの SHA（小文字の 16 進数 40 桁）を指定してください。");
  if (!Array.isArray(pulls)) throw new Error("pulls に PR の配列を指定してください。");
  const seen = new Set<number>();
  for (const p of pulls) {
    if (!validId(p?.number) || seen.has(p.number)) throw new Error("PR の番号が不正か重複しています。");
    seen.add(p.number);
    if (!validCommit(p.head)) throw new Error(`#${p.number} の head にコミットの SHA を指定してください。`);
    if (!Array.isArray(p.before) || !p.before.every(validId)) {
      throw new Error(`#${p.number} の before に先に入れる PR の番号を配列で指定してください。`);
    }
  }
  using store = mkdtempDisposableSync(join(tmpdir(), "whyline-commits-"));
  const { ordered, waiting } = pulls.length ? prepare(store.path, main, pulls) : { ordered: [], waiting: [] };
  const result = search(ordered, (subset, task) => {
    console.error("main", main, ...subset.map(p => `#${p.number} ${p.head}`));
    return trial(store.path, main, subset, task);
  });
  return { main, ordered, waiting, ...result };
}
