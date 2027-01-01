import { readCue } from "../external/cue.ts";
import { list, repo, repositoryUrl, type Api } from "../github/api.ts";
import { validId, type GitHubPull, type Issue, type Milestone } from "../github/responses.ts";

export const base = `https://github.com/${repo}`;
export const pages = "https://hyt-sasaki.github.io/whyline/";
export const development = 7;
export const pinnedIssue = 182;
const slices = ["S0", "S1", "S2a", "S2b", "S2c", "S3", "S4", "S5", "S6"];
// この順に表示する。number は GitHub のマイルストーンの番号で、表示名（code）とは別に決まり、あとから変わらない。
const goals = [
  { id: "GOAL-9bj3", code: "M1", number: 1 }, { id: "GOAL-d61y", code: "M1.5", number: 8 },
  { id: "GOAL-m483", code: "M2", number: 2 }, { id: "GOAL-1vh3", code: "M3", number: 3 },
  { id: "GOAL-ajzv", code: "M4", number: 4 }, { id: "GOAL-wcvg", code: "M5", number: 5 },
  { id: "GOAL-hnsk", code: "M6", number: 6 },
] as const;

type Goal = { status: string; title: string; due?: string };
export type Pull = GitHubPull & { targets: number[]; closes: number[] };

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
  const nodes = readCue(["ledger/goals.cue", "-e", "nodes"]) as Record<string, Goal>;
  const milestones = [...list<Milestone>(api, "milestones?state=all")];
  if (!milestones.some(m => m.number === development)) throw new Error("開発者体験のマイルストーンを確認してください。");
  const stages = goals.map(({ id, code, number }) => {
    const milestone = milestones.find(m => m.number === number);
    const goal = nodes[id];
    if (!goal || !milestone) throw new Error(`${code} と ${id} の対応を確認してください。`);
    const assigned = issues.filter(i => i.milestone?.number === number);
    const due = goal.due ?? milestone.due_on?.slice(0, 10) ?? "未定";
    return { id, code, number, goal, due, closed: assigned.filter(i => i.state === "closed").length, total: assigned.length };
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
