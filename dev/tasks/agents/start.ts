import {
  createOriginBranch, currentBranch, gitOutput, hasCommitsOutside, noGitPrompt, originBranches,
} from "../../modules/external/git.ts";

const usage = "使い方: mise run start -- <Issue の番号> [--base <ブランチ>] [--name <ブランチ名>]\n" +
  "Issue の番号は正の整数で指定してください。既定では origin/main から issue/<番号> を作ります。\n" +
  "main 以外のブランチでは、引数なしで実行すると、いまのブランチを切り替えずに origin に作ります。";

function options([issue, ...args]: string[]) {
  if (!/^[1-9]\d*$/.test(issue) || !Number.isSafeInteger(Number(issue))) throw new Error(usage);
  let base, name;
  for (let i = 0; i < args.length; i += 2) {
    const value = args[i + 1];
    if (!value) throw new Error(usage);
    if (args[i] === "--base" && !base) base = value;
    else if (args[i] === "--name" && !name) name = value;
    else throw new Error(usage);
  }
  return { issue, base, name };
}

function tryGit<T>(fix: string, run: () => T) {
  try {
    return run();
  } catch {
    throw new Error(fix);
  }
}

export function start(args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  const settings = { cwd, env: { ...env, ...noGitPrompt }, stdio: "pipe", timeout: 15_000 } as const;
  const git = (fix: string, ...command: string[]) => tryGit(fix, () => gitOutput(command, settings)).replace(/\n$/, "");
  function checkBranch(flag: string, value: string) {
    const fix = `${flag} には有効なブランチ名を指定してください。`;
    // --branch は @{-1} を前のブランチ名に展開する。指定した名前そのものだけを使う。
    if (value === "@" || value.startsWith("refs/") || git(fix, "check-ref-format", "--branch", value) !== value) {
      throw new Error(fix);
    }
  }

  const inspect = "作業中のリポジトリで git status を確認してください。";
  const remote = "origin の接続先とアクセス権を確認してください。";
  const originUrl = () => git(remote, "remote", "get-url", "origin");
  function checkDestination(url = originUrl()) {
    if (git(remote, "remote", "get-url", "--push", "--all", "origin") !== url) {
      throw new Error("origin の取得先と push 先が同じ 1 か所か確認してください。");
    }
    return url;
  }
  const track = (branch: string) => git(
    `origin に ${branch} があります。git fetch origin の後、git branch --set-upstream-to で追跡先を設定してください。`,
    "branch", `--set-upstream-to=origin/${branch}`, branch);

  // 手元で作ったブランチを、未コミットの変更を残したまま記録する。
  function recordCurrent() {
    const current = tryGit(inspect, () => currentBranch(settings));
    if (!current || current === "main") throw new Error(usage);
    checkDestination();
    git(remote, "fetch", "--no-tags", "--recurse-submodules=no", "origin", "+refs/heads/*:refs/remotes/origin/*");
    const heads = tryGit(remote, () => originBranches(["*"], settings));
    if (heads.has(current)) {
      track(current);
      return `origin にある ${current} を追跡先に設定しました。`;
    }
    // refs/remotes/origin/ には GitHub にないものもある。origin が答えた SHA だけを送信済みとみなす。
    if (tryGit(inspect, () => hasCommitsOutside([...heads.values()], settings))) {
      throw new Error(`手元だけのコミットがあるため、push しませんでした。git push -u origin ${current} で、検査を通してから送ってください。`);
    }
    const head = git(inspect, "rev-parse", "HEAD");
    const retry = `origin に ${current} を新規作成できませんでした。もう一度 mise run start を実行してください。`;
    if (!tryGit(retry, () => createOriginBranch(current, head, settings))) throw new Error(retry);
    track(current);
    return `いまのコミット ${head} で origin に ${current} を作成しました。`;
  }
  if (!args.length) return recordCurrent();

  const requested = options(args);
  const base = requested.base ?? "origin/main";
  const branch = base.replace(/^origin\//, "");
  const name = requested.name ?? `issue/${requested.issue}`;
  // 既定名は固定の main と検査済みの正の整数から作る。自由に入力できる名前を Git で確かめる。
  if (requested.base) checkBranch("--base", branch);
  if (requested.name) checkBranch("--name", name);
  const clean = () => !git(inspect, "status", "--porcelain", "--untracked-files=normal", "--ignore-submodules=none");
  if (!clean()) throw new Error("未コミットの変更があります。コミットするか、未追跡のファイルも含めて退避してください。");
  const target = "refs/heads/" + name;
  const exists = `${name} はすでにあります。--name で別のブランチ名を指定してください。`;
  if (git(inspect, "for-each-ref", "--format=%(refname)", target)) throw new Error(exists);

  // 手元だけのコミットを検査なしで送らない。比較元は origin にある同名のブランチと照合する。
  const update = `${base} と origin の先頭が一致するか確認できません。git fetch origin の後、--base origin/<ブランチ名> を指定してください。`;
  const ref = base.startsWith("origin/") ? "refs/remotes/" + base : "refs/heads/" + base;
  const commit = git(update, "show-ref", "--verify", "--hash", ref);
  const url = checkDestination();
  const heads = tryGit(remote, () => originBranches([branch, name], settings));
  if (heads.has(name)) throw new Error(exists);
  if (heads.get(branch) !== commit) throw new Error(update);

  // SHA と同じ名前の手元のブランチを switch が選ばないよう、コミットを明示する。
  const revision = commit + "^{commit}";
  git("ブランチを作れません。git status と --name を確認してください。",
    "switch", "--no-track", "--no-overwrite-ignore", "-c", name, revision);
  const unchanged = () => git(inspect, "symbolic-ref", "HEAD") === target &&
    git(inspect, "rev-parse", "HEAD") === commit && clean();
  if (!unchanged()) throw new Error("切り替え後に変更があります。push せずに止めました。git status と git log を確認してください。");

  const failed = `手元の ${name} は残しました。origin に新規作成できたか確認し、別の名前で始めるには --name を使ってください。`;
  try {
    // includeIf の onbranch で切り替え後に push 先だけが変わることがある。
    checkDestination(url);
    if (!tryGit(failed, () => createOriginBranch(name, commit, settings))) throw new Error(failed);
  } catch (error) {
    if (unchanged()) git(inspect, "switch", "--no-overwrite-ignore", "-");
    throw error;
  }
  track(name);
  return `${base} と同じ ${commit} で origin に ${name} を作成しました。`;
}

if (import.meta.main) {
  try {
    console.log(start(process.argv.slice(2), process.cwd(), process.env));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
