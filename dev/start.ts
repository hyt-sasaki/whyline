import { gitOutput, noGitPrompt } from "./external/git.ts";

const usage = "使い方: mise run start -- <Issue の番号> [--base <ブランチ>] [--name <ブランチ名>]\n" +
  "Issue の番号は正の整数で指定してください。既定では origin/main から dot/whyline-<番号> を作ります。";

function git(fix: string, ...args: string[]) {
  try {
    return gitOutput(args, { stdio: "pipe", timeout: 15_000, env: { ...process.env, ...noGitPrompt } }).replace(/\n$/, "");
  } catch {
    throw new Error(fix);
  }
}

function checkBranch(flag: string, name: string) {
  const fix = `${flag} には有効なブランチ名を指定してください。`;
  // --branch は @{-1} を前のブランチ名に展開する。指定した名前そのものだけを使う。
  if (name === "@" || name.startsWith("refs/") || git(fix, "check-ref-format", "--branch", name) !== name) {
    throw new Error(fix);
  }
}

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
  base ??= "origin/main";
  name ??= `dot/whyline-${issue}`;
  const branch = base.replace(/^origin\//, "");
  checkBranch("--base", branch);
  checkBranch("--name", name);
  return { base, branch, name };
}

function start(args: string[]) {
  const { base, branch, name } = options(args);
  const inspect = "作業中のリポジトリで git status を確認してください。";
  const clean = () => !git(inspect, "status", "--porcelain", "--untracked-files=normal", "--ignore-submodules=none");
  if (!clean()) throw new Error("未コミットの変更があります。コミットするか、未追跡のファイルも含めて退避してください。");
  const target = "refs/heads/" + name;
  const exists = `${name} はすでにあります。--name で別のブランチ名を指定してください。`;
  if (git(inspect, "for-each-ref", "--format=%(refname)", target)) throw new Error(exists);

  // 手元だけのコミットを検査なしで送らない。比較元は origin にある同名のブランチと照合する。
  const update = `${base} と origin の先頭が一致するか確認できません。git fetch origin の後、--base origin/<ブランチ名> を指定してください。`;
  const ref = base.startsWith("origin/") ? "refs/remotes/" + base : "refs/heads/" + base;
  const commit = git(update, "show-ref", "--verify", "--hash", ref);
  const remote = "origin の接続先とアクセス権を確認してください。";
  const url = git(remote, "remote", "get-url", "origin");
  function checkDestination() {
    if (git(remote, "remote", "get-url", "--push", "--all", "origin") !== url) {
      throw new Error("origin の取得先と push 先が同じ 1 か所か確認してください。");
    }
  }
  checkDestination();
  const source = "refs/heads/" + branch;
  const heads = git(remote, "ls-remote", "--refs", "origin", source, target).split("\n");
  if (heads.some(line => line.endsWith("\t" + target))) throw new Error(exists);
  if (!heads.includes(commit + "\t" + source)) throw new Error(update);

  // SHA と同じ名前の手元のブランチを switch や push が選ばないよう、コミットを明示する。
  const revision = commit + "^{commit}";
  git("ブランチを作れません。git status と --name を確認してください。",
    "switch", "--no-track", "--no-overwrite-ignore", "-c", name, revision);
  const unchanged = () => git(inspect, "symbolic-ref", "HEAD") === target &&
    git(inspect, "rev-parse", "HEAD") === commit && clean();
  if (!unchanged()) throw new Error("切り替え後に変更があります。push せずに止めました。git status と git log を確認してください。");

  const failed = `手元の ${name} は残しました。origin に新規作成できたか確認し、別の名前で始めるには --name を使ってください。`;
  try {
    // ブランチごとに push 先を変える設定もある。
    checkDestination();
    const refspec = `${revision}:${target}`;
    // 空の lease で既存ブランチへの更新を禁じる。同じ SHA なら終了 0 になるため、新規作成の印も確かめる。
    const result = git(failed, "push", "--porcelain", "--no-verify", "--no-follow-tags", "--recurse-submodules=no",
      `--force-with-lease=${target}:`, "origin", refspec);
    if (!result.split("\n").some(line => line.startsWith(`*\t${refspec}\t`))) throw new Error(failed);
  } catch (error) {
    if (unchanged()) git(inspect, "switch", "--no-overwrite-ignore", "-");
    throw error;
  }
  console.log(`${base} と同じ ${commit} で origin に ${name} を作成しました。`);
}

try {
  start(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
