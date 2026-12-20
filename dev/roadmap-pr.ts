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

function active(pr: Pull): boolean {
  return pr.state === "open" && pr.base.ref === "main" && pr.base.repo.full_name === repo;
}

function getPull(api: Api, number: number): Pull {
  const pr = api("GET", `pulls/${checkedNumber(number)}`) as Pull;
  if (pr.number !== number || !/^[0-9a-f]{40}$/.test(pr.head.sha)) {
    throw new Error("PR の番号と head を確認できません。GitHub の応答を確認してください。");
  }
  return pr;
}

const changed = "検査中に PR が変わりました。最新の head と本文で検査し直してください。";
const message = (error: unknown) => error instanceof Error ? error.message : "GitHub の応答を確認し、再実行してください。";

function openPulls(api: Api): Pull[] {
  const pulls = [...list<Pull>(api, "pulls?state=open&base=main")].filter(active);
  // ページの境界がずれて別の PR が抜けた疑いがあれば、古い一覧では成功させない。
  if (new Set(pulls.map(pr => pr.number)).size !== pulls.length) throw new Error(changed);
  return pulls;
}

// GitHub のステータスは PR 番号ではなく SHA と context で共有される。
// 同じ head の全 PR を個別に転記し、全件を読み直すまで成功を書かない。
function checkHead(api: Api, seed: Pull, mode: Mode): void {
  const sha = seed.head.sha;
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("PR の head を確認してください。");
  const members = () => openPulls(api).filter(pr => pr.head.sha === sha);
  const report = (state: "pending" | "failure" | "success", description: string) => {
    if (mode === "preview") return;
    const target_url = mode === "workflow"
      ? `https://github.com/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : `https://github.com/${repo}/pull/${seed.number}`;
    api("POST", `statuses/${sha}`, { context: "roadmap", state, description, target_url });
  };
  report("pending", "PR と Issue のマイルストーンを確認しています。");
  try {
    const pulls = members();
    if (!pulls.some(pr => pr.number === seed.number && pr.body === seed.body)) throw new Error(changed);
    // 管理者が指定していない PR を手元から変更しない。
    if (mode !== "workflow" && pulls.length > 1) {
      throw new Error("同じ head の PR が複数あります。ほかの PR を閉じるか、別のコミットに分けてから再実行してください。");
    }

    const targets = new Map<number, number>();
    const failures: string[] = [];
    for (const pr of pulls) {
      const number = checkedNumber(pr.number);
      try {
        const target = milestone(pr, api);
        if (mode === "preview") {
          console.log(`PR #${number} の設定先はマイルストーン #${target} です（書き込みなし）。`);
          return;
        }
        if (pr.milestone?.number !== target) {
          const latest = getPull(api, number);
          if (!active(latest) || latest.head.sha !== sha || latest.body !== pr.body) throw new Error(changed);
          api("PATCH", `issues/${number}`, { milestone: target });
        }
        targets.set(number, target);
      } catch (error) {
        failures.push(`PR #${number}: ${message(error)}`);
      }
    }
    if (failures.length) throw new Error(failures.join("\n"));

    // ほかの PR への転記中に Issue が変わっていないか、各本文の転記元を読み直す。
    for (const pr of pulls) {
      try {
        if (milestone(pr, api) !== targets.get(pr.number)) {
          throw new Error("検査中に Issue のマイルストーンが変わりました。再実行してください。");
        }
      } catch (error) {
        throw new Error(`PR #${pr.number}: ${message(error)}`);
      }
    }
    // 成功の直前に同じ SHA の全件を再取得し、PR の増減・本文変更・転記漏れを検出する。
    const latest = new Map(members().map(pr => [pr.number, pr]));
    if (latest.size !== pulls.length) throw new Error(changed);
    for (const pr of pulls) {
      const current = latest.get(pr.number);
      if (!current || current.body !== pr.body) throw new Error(changed);
      if (current.milestone?.number !== targets.get(pr.number)) {
        throw new Error(`PR #${pr.number} にマイルストーンが反映されませんでした。権限と Issue の最新の設定を確認し、再実行してください。`);
      }
    }
    const description = pulls.length === 1
      ? `PR #${seed.number} のマイルストーンは #${targets.get(seed.number)} です。`
      : `同じ head の PR ${pulls.length} 件すべてでマイルストーンを確認しました。`;
    report("success", description);
    console.log(description);
  } catch (error) {
    report("failure", message(error).split("\n")[0].slice(0, 140));
    throw error;
  }
}

// ある head の失敗で別の head の再検査を中断しない。
function checkHeads(api: Api, pulls: Pull[]): void {
  const failed: string[] = [];
  const heads = new Map(pulls.map(pr => [pr.head.sha, pr]));
  for (const pr of heads.values()) {
    try { checkHead(api, pr, "workflow"); }
    catch (error) { failed.push(message(error)); }
  }
  if (failed.length) throw new Error(failed.join("\n"));
}

export function checkPull(api: Api, number: number, mode: Mode, eventHeads: string[] = []): void {
  const pr = getPull(api, number);
  if (mode !== "workflow") {
    if (!active(pr)) throw new Error("main 宛ての開いた PR を指定してください。");
    if (mode === "bootstrap") confirmBootstrap(pr);
    return checkHead(api, pr, mode);
  }

  // close・宛先変更・push では、元の SHA を使い続ける PR も再検査する。
  const affected = active(pr) ? [pr] : [];
  const previous = new Set(eventHeads);
  if (active(pr)) previous.delete(pr.head.sha);
  else previous.add(pr.head.sha);
  if (previous.size) affected.push(...openPulls(api).filter(item => previous.has(item.head.sha)));
  checkHeads(api, affected);
}

export function checkIssue(api: Api, issue: number): void {
  checkHeads(api, openPulls(api).filter(pr => references(pr.body).includes(issue)));
}

function run(args: string[]): void {
  if (process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_REPOSITORY === repo && !args.length) {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, "utf8"));
    if (process.env.GITHUB_EVENT_NAME === "pull_request_target") {
      const heads = [event.pull_request?.head?.sha, event.before].filter(sha => typeof sha === "string");
      return checkPull(github, event.number, "workflow", heads);
    }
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
