import { exportCue } from "../external/cue.ts";
import { list, repo, repositoryUrl, type Api } from "../github/api.ts";

export const base = `https://github.com/${repo}`;
export const pages = "https://hyt-sasaki.github.io/whyline/";
export const development = 7;
export const pinnedIssue = 182;
const slices = ["S0", "S1", "S2a", "S2b", "S2c", "S3", "S4", "S5", "S6"];
// GitHub のマイルストーン番号は、表示名を変更しても変わらない。
const goals = ["GOAL-9bj3", "GOAL-m483", "GOAL-1vh3", "GOAL-ajzv", "GOAL-wcvg", "GOAL-hnsk"];

type Milestone = { number: number; due_on: string | null };
type Goal = { status: string; title: string; due?: string };
export type Issue = {
  number: number; state: "open" | "closed"; milestone: Milestone | null; pull_request?: unknown;
  node_id: string; title: string; body: string | null; user: { login: string } | null;
  created_at: string; closed_at: string | null; labels: { name: string }[];
  repository_url: string; sub_issues_summary?: { total: number; completed: number };
  issue_dependencies_summary?: { blocked_by: number };
};

export type GitHubPull = Pick<Issue, "number" | "node_id" | "title" | "state" | "milestone" | "body" | "labels"> & {
  draft: boolean; updated_at: string; merged_at: string | null; head: { sha: string }; base: { ref: string; sha: string };
  stack?: { id: number; base: { ref: string }; position: number; size: number } | null;
};
type Repository = { id: number; full_name: string };
// changed_files と mergeable は、一覧の応答にはなく、1 件ずつ読んだときだけ付く。
export type PullDetail = GitHubPull & {
  head: { repo: Repository | null }; base: { repo: Repository };
  changed_files: number; mergeable: boolean | null; mergeable_state: string;
};
export type Pull = GitHubPull & { targets: number[]; closes: number[] };

export function validId(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

export function readPull(api: Api, number: number | string) {
  return api("GET", `pulls/${number}`) as PullDetail;
}

// Issues API には PR が混ざる。別のリポジトリの子や依存を同じ番号の Issue と取り違えない。
export function localIssues(api: Api, path: string): Issue[] {
  return [...list<Issue>(api, path)].filter(i =>
    !i.pull_request && (!i.repository_url || i.repository_url === repositoryUrl));
}

export function readIssues(api: Api): Issue[] {
  const issues = localIssues(api, "issues?state=all&sort=created&direction=asc");
  if (issues.some(i => !validId(i.number)) || new Set(issues.map(i => i.number)).size !== issues.length) {
    throw new Error("Issue を特定できません。番号の誤りや重複がないか確認してください。");
  }
  return issues;
}

export function roadmap(api: Api, issues: Issue[], withChildren = false) {
  const nodes: Record<string, Goal> = JSON.parse(exportCue(["ledger/goals.cue", "-e", "nodes"]));
  const milestones = [...list<Milestone>(api, "milestones?state=all")];
  if (!milestones.some(m => m.number === development)) throw new Error("開発者体験のマイルストーンを確認してください。");
  const stages = goals.map((id, index) => {
    const number = index + 1;
    const milestone = milestones.find(m => m.number === number);
    const goal = nodes[id];
    if (!goal || !milestone) throw new Error(`M${number} と ${id} の対応を確認してください。`);
    const assigned = issues.filter(i => i.milestone?.number === number);
    const due = goal.due ?? milestone.due_on?.slice(0, 10) ?? "未定";
    return { id, number, goal, due, closed: assigned.filter(i => i.state === "closed").length, total: assigned.length };
  });
  const byId = new Map(issues.map(i => [i.number, i]));
  const progress = slices.map((name, index) => {
    const number = index + 8;
    const parent = byId.get(number);
    if (!parent) throw new Error(`スライス ${name} の親 Issue #${number} がありません。`);
    // 固定 Issue だけを更新するときは GitHub の集計済みの件数を使える。
    const summary = parent.sub_issues_summary;
    const children = withChildren || !summary ? localIssues(api, `issues/${number}/sub_issues`) : [];
    const counts = summary && !withChildren ? summary :
      { completed: children.filter(i => i.state === "closed").length, total: children.length };
    return { name, parent, children, ...counts };
  });
  const open = issues.filter(i => i.milestone?.number === development && i.state === "open").length;
  return { stages, progress, open };
}
export type Roadmap = ReturnType<typeof roadmap>;
