import { github, list, repo as ownRepo, runGh, type Api } from "./api.ts";
import type { Comment, GitHubPull, Issue } from "./responses.ts";

function run(args: string[], purpose: string, input?: string): string {
  try {
    return runGh(args, { input, stdio: ["pipe", "pipe", "pipe"], timeout: 60_000, maxBuffer: 32 << 20 });
  } catch {
    // 非公開の入力を含むことがあるため、コマンドのエラーを転送しない。
    throw new Error(`${purpose}に失敗しました。コマンドとその実行権限を確認してください。`);
  }
}

function pages(repo: string, path: string): unknown[] {
  const text = run(["api", "--paginate", "--slurp", `repos/${repo}/${path}`], "GitHub の読み取り");
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value) || value.some(page => !Array.isArray(page))) throw new Error("GitHub の一覧が配列ではありません。");
  return value.flat();
}

export function listIssues(repo: string): unknown[] {
  // 仕分けで個々の値を検査する前に、全行がオブジェクトか確かめ、一覧に混ざる PR を除く。
  return pages(repo, "issues?state=all&per_page=100").filter(item => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) throw new Error("JSON のオブジェクトを指定してください。");
    return !("pull_request" in item && item.pull_request);
  });
}

export function listOpenMilestones(repo: string): unknown[] {
  return pages(repo, "milestones?state=open&per_page=100");
}

type Draft = { title: string; body: string; labels: string[]; milestone?: string };

export function createIssue(repo: string, draft: Draft) {
  const url = run(["issue", "create", "--repo", repo, "--title", draft.title, "--body-file", "-",
    ...draft.labels.flatMap(label => ["--label", label]), ...(draft.milestone ? ["--milestone", draft.milestone] : [])],
    "Issue の作成", draft.body).trim();
  const created = URL.parse(url);
  const path = created?.pathname.split("/") ?? [];
  const number = path[4];
  if (created?.origin !== "https://github.com" || path.slice(1, 4).join("/") !== `${repo}/issues` || !/^[1-9]\d*$/.test(number ?? "")) {
    throw new Error("作成結果から Issue 番号を確認できません。再実行の前に GitHub を確認してください。");
  }
  return { url, number: Number(number) };
}

// だれでもコメントできるので、理由として読むのはリポジトリ所有者のコメントだけにする。
export function readPriorityIssues(api: Api = github) {
  const [owner] = ownRepo.split("/");
  const issues = [...list<Pick<Issue, "number" | "title" | "pull_request">>(api, "issues?labels=priority:high&state=open")].filter(issue => !issue.pull_request)
    .map(({ number, title }) => ({
      number, title, comments: [...list<Comment>(api, `issues/${number}/comments`)].filter(({ user }) => user?.login === owner),
    }));
  const pulls = issues.length ? [...list<Pick<GitHubPull, "number" | "state" | "body" | "merged_at">>(api, "pulls?state=all&sort=created&direction=asc")] : [];
  return { issues, pulls };
}

// since は更新日で絞るので、作った日で選び直す。
function readOpened(from: number, to: number, api: Api) {
  const since = new Date(from).toISOString();
  return [...list<Pick<Issue, "number" | "title" | "body" | "user" | "created_at" | "pull_request">>(api, `issues?state=all&since=${since}&sort=created&direction=asc`)]
    .filter(({ created_at }) => Date.parse(created_at) >= from && Date.parse(created_at) < to);
}

export function readOpenedIssues(from: number, to: number, api: Api = github) {
  return readOpened(from, to, api).filter(issue => !issue.pull_request);
}

// 本文を報告に写すので、だれでも開ける PR のうち、リポジトリ所有者のものだけを読む。
export function readOpenedPulls(from: number, to: number, api: Api = github) {
  const [owner] = ownRepo.split("/");
  return readOpened(from, to, api).filter(({ pull_request, user }) => pull_request && user?.login === owner);
}
