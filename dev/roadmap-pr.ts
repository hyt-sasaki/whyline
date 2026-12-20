import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { github, list, repo, type Api } from "./roadmap-github.ts";

type Item = { number: number; milestone: { number: number } | null; pull_request?: unknown };
type Pull = Item & {
  state: string; body: string | null;
  head: { sha: string; repo: { full_name: string } | null };
  base: { ref: string; sha: string; repo: { full_name: string } };
};
const choose = "M1〜M6 の REQ なら該当する GOAL、開発にだけ要る変更なら「開発者体験」を付けてください。";

// 本文の例（コメント、コードブロック、インラインコード）や単なる #番号 は対象外。
export function references(body: string | null): number[] {
  const found = new Set<number>();
  let fence = "";
  let comment = false;
  for (const line of (body ?? "").split(/\r?\n/)) {
    const start = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (start?.startsWith(fence) && line.trim() === start) fence = "";
      continue;
    }
    if (!comment && start) { fence = start; continue; }
    // コード例の中の <!-- で、それ以降の実際の指定を隠さない。
    const text = line.replace(/(\x60+)[^\x60]*?\1/g, " ").split(/(<!--|-->)/).map(part => {
      if (part === "<!--") comment = true;
      if (part === "-->") comment = false;
      return comment ? "" : part;
    }).join(" ");
    const keyword = /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+(?:([\w.-]+\/[\w.-]+))?#(\d+)\b/gi;
    for (const match of text.matchAll(keyword)) {
      if (!match[1] || match[1].toLowerCase() === repo) found.add(Number(match[2]));
    }
  }
  return [...found];
}

function checkedNumber(n: number): number {
  if (!Number.isSafeInteger(n) || n < 1) throw new Error("Issue または PR の番号を確認してください。");
  return n;
}

function milestone(pr: Pull, api: Api): number {
  const numbers = references(pr.body);
  if (!numbers.length) {
    if (!pr.milestone) throw new Error("本文に Closes #番号 を書くか、PR にマイルストーンを付けてください。");
    return checkedNumber(pr.milestone.number);
  }
  function read(n: number): number {
    const issue = api("GET", `issues/${checkedNumber(n)}`) as Item;
    if (issue.number !== n || issue.pull_request) throw new Error(`#${n} は対象の Issue ではありません。本文の番号を直してください。`);
    if (!issue.milestone) throw new Error(`Issue #${n} にマイルストーンがありません。${choose}`);
    return checkedNumber(issue.milestone.number);
  }
  const target = read(numbers[0]);
  for (const n of numbers.slice(1)) {
    if (read(n) !== target) {
      throw new Error(`Issue #${numbers[0]} と #${n} のマイルストーンが違います。マイルストーンごとに PR を分けてください。`);
    }
  }
  return target;
}

type Mode = "workflow" | "preview" | "bootstrap";

// 導入 PR では既定ブランチにまだ workflow がない。管理者の手元でも同じ判定だけを配信する。
function confirmBootstrap(pr: Pull): void {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", timeout: 10_000 }).trim();
  const workflow = ".github/workflows/pr.yml";
  if (pr.head.repo?.full_name !== repo || pr.head.sha !== git("rev-parse", "HEAD")
      || git("status", "--porcelain") || !git("ls-tree", "HEAD", "--", workflow)
      || git("ls-tree", pr.base.sha, "--", workflow)) {
    throw new Error("初回の配信には、pr.yml 導入前の main 宛てで、レビュー済みの同じリポジトリの PR head と未編集の作業ツリーが必要です。");
  }
}

export function checkPull(api: Api, number: number, mode: Mode): void {
  const get = () => {
    const item = api("GET", `pulls/${checkedNumber(number)}`) as Pull;
    if (item.number !== number || !/^[0-9a-f]{40}$/.test(item.head.sha)) {
      throw new Error("PR の番号と head を確認できません。GitHub の応答を確認してください。");
    }
    return item;
  };
  const pr = get();
  const active = (item: Pull) => item.state === "open" && item.base.ref === "main" && item.base.repo.full_name === repo;
  if (!active(pr)) {
    if (mode === "workflow") return;
    throw new Error("main 宛ての開いた PR を指定してください。");
  }
  if (mode === "bootstrap") confirmBootstrap(pr);
  const report = (state: "pending" | "failure" | "success", description: string) => {
    if (mode === "preview") return;
    const target_url = mode === "workflow"
      ? `https://github.com/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : `https://github.com/${repo}/pull/${number}`;
    api("POST", `statuses/${pr.head.sha}`, { context: "roadmap", state, description, target_url });
  };
  const current = () => {
    const latest = get();
    if (!active(latest) || latest.head.sha !== pr.head.sha || latest.body !== pr.body) {
      throw new Error("検査中に PR が変わりました。最新の head と本文で検査し直してください。");
    }
    return latest;
  };
  report("pending", "PR と Issue のマイルストーンを確認しています。");
  try {
    const target = milestone(pr, api);
    if (mode === "preview") {
      console.log(`PR #${number} の設定先はマイルストーン #${target} です（書き込みなし）。`);
      return;
    }
    if (pr.milestone?.number !== target) {
      current();
      api("PATCH", `issues/${number}`, { milestone: target });
    }
    // GitHub は権限が足りないとき、成功応答でも milestone を無視することがある。
    const latest = current();
    if (latest.milestone?.number !== target || milestone(latest, api) !== target) {
      throw new Error("PR にマイルストーンが反映されませんでした。権限と Issue の最新の設定を確認し、再実行してください。");
    }
    const description = `PR #${number} のマイルストーンは #${target} です。`;
    report("success", description);
    console.log(description);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "GitHub の応答を確認し、再実行してください。";
    report("failure", reason.slice(0, 140));
    throw error;
  }
}

export function checkIssue(api: Api, issue: number): void {
  const affected = [...list<Pull>(api, "pulls?state=open&base=main")].filter(pr => references(pr.body).includes(issue));
  const failed: number[] = [];
  for (const pr of affected) {
    try { checkPull(api, pr.number, "workflow"); }
    catch (error) {
      console.error(`PR #${pr.number}:`, error instanceof Error ? error.message : error);
      failed.push(pr.number);
    }
  }
  if (failed.length) throw new Error(`PR #${failed.join("、#")} の roadmap が失敗しました。上の直し方を確認してください。`);
}

function run(args: string[]): void {
  if (process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_REPOSITORY === repo && !args.length) {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, "utf8"));
    if (process.env.GITHUB_EVENT_NAME === "pull_request_target") return checkPull(github, event.number, "workflow");
    if (process.env.GITHUB_EVENT_NAME === "issues") return checkIssue(github, checkedNumber(event.issue.number));
  }
  const [flag, n, option, ...extra] = args;
  if (process.env.CI || process.env.GITHUB_ACTIONS || flag !== "--pr" || !/^[1-9]\d*$/.test(n)
      || (option !== undefined && option !== "--publish") || extra.length) {
    throw new Error("使い方: mise exec -- node dev/roadmap-pr.ts --pr <PR 番号> [--publish]");
  }
  checkPull(github, Number(n), option ? "bootstrap" : "preview");
}

if (import.meta.main) {
  try { run(process.argv.slice(2)); }
  catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
