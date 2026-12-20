import { execFileSync } from "node:child_process";
import { github, list, repo, type Api } from "./roadmap-github.ts";

const title = "ロードマップ";
const marker = "<!-- whyline:roadmap -->";
const base = `https://github.com/${repo}`;
const day = 86_400_000;
const slices = ["S0", "S1", "S2a", "S2b", "S2c", "S3", "S4", "S5", "S6"];
// GitHub のマイルストーン番号は、表示名を変更しても変わらない。
const goals = ["GOAL-9bj3", "GOAL-m483", "GOAL-1vh3", "GOAL-ajzv", "GOAL-wcvg", "GOAL-hnsk"];
const development = 7;

type Milestone = { number: number; due_on: string | null };
type Issue = {
  number: number; state: string; milestone: Milestone | null; pull_request?: unknown;
  node_id: string; title: string; body: string | null; user: { login: string } | null;
  sub_issues_summary?: { total: number; completed: number };
};
type Pull = { merged_at: string | null; updated_at: string; milestone: Milestone | null };
type Goal = { status: string; title: string; due?: string };

// REQ-qprx（残りの計画を表示する）が入ったら、その出力に切り替える。
function readGoals(): Record<string, Goal> {
  return JSON.parse(execFileSync("cue", ["export", "ledger/goals.cue", "-e", "nodes"], {
    encoding: "utf8", timeout: 15_000,
  }));
}

function recent(api: Api, now: number): string[] {
  const product = { name: "本機能", week: 0, fortnight: 0 };
  const dev = { name: "開発者体験", week: 0, fortnight: 0 };
  let other = 0;
  // マージ時刻で数える。更新時刻が期間外に入れば、それ以降のページにも対象はない。
  for (const pr of list<Pull>(api, "pulls?state=closed&sort=updated&direction=desc")) {
    if (Date.parse(pr.updated_at) < now - 14 * day) break;
    if (!pr.merged_at) continue;
    const age = now - Date.parse(pr.merged_at);
    if (age < 0 || age > 14 * day) continue;
    const n = pr.milestone?.number;
    const stream = n === development ? dev : n && n <= goals.length ? product : undefined;
    if (!stream) { other++; continue; }
    stream.fortnight++;
    if (age >= 7 * day) continue;
    stream.week++;
  }
  const streams = [product, dev];
  return [
    ...streams.filter(s => !s.week).map(s => `> **${s.name}で 7 日以上、マージした PR がありません。**\n`),
    `直近 14 日にマージした PR（${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC 時点）`,
    "",
    "| ストリーム | 14 日間 | うち直近 7 日間 |",
    "| --- | ---: | ---: |",
    ...streams.map(s => `| ${s.name} | ${s.fortnight} 件 | ${s.week} 件 |`),
    ...(other ? ["", `このほかに M1〜M6・開発者体験のマイルストーンがない PR が ${other} 件あります。`] : []),
  ];
}

function render(api: Api, issues: Issue[], now: number): string {
  const nodes = readGoals();
  const milestones = [...list<Milestone>(api, "milestones?state=all")];
  if (!milestones.some(m => m.number === development)) throw new Error("開発者体験のマイルストーンを確認してください。");
  const rows = goals.map((id, index) => {
    const number = index + 1;
    const milestone = milestones.find(m => m.number === number);
    const goal = nodes[id];
    if (!goal || !milestone) throw new Error(`M${number} と ${id} の対応を確認してください。`);
    const assigned = issues.filter(i => i.milestone?.number === number);
    const closed = assigned.filter(i => i.state === "closed").length;
    const due = goal.due ?? milestone.due_on?.slice(0, 10) ?? "未定";
    return `| [M${number}](${base}/milestone/${number}) | ${goal.title}（${id}） | ${goal.status} | ${closed} / ${assigned.length} | ${due} |`;
  });
  const children = slices.map((name, index) => {
    const number = index + 8;
    const parent = issues.find(i => i.number === number);
    if (!parent) throw new Error(`スライス ${name} の親 Issue #${number} がありません。`);
    let counts = parent.sub_issues_summary;
    if (!counts) {
      const sub = [...list<Issue>(api, `issues/${number}/sub_issues`)];
      counts = { completed: sub.filter(i => i.state === "closed").length, total: sub.length };
    }
    return `| ${name}（#${number}） | ${counts.completed} / ${counts.total} |`;
  });
  const open = issues.filter(i => i.milestone?.number === development && i.state === "open").length;
  return [
    ...recent(api, now), "", "## 本機能", "",
    "| 段階 | GOAL | 状態 | 閉じた Issue / 全件 | 期日 |", "| --- | --- | --- | ---: | --- |", ...rows,
    "", "### M1 のスライス", "", "| 親 Issue | 閉じた子 Issue / 全件 |", "| --- | ---: |", ...children,
    "", "## 開発者体験", "", `[開いている Issue](${base}/milestone/${development}) は ${open} 件です。`,
    "", "この本文は main の更新時と毎日、自動で書き直します。", "", marker,
  ].join("\n");
}

function ensurePinned(api: Api, id: string): void {
  const current = api("POST", "graphql", {
    query: "query($id: ID!) { node(id: $id) { ... on Issue { isPinned } } }", variables: { id },
  }) as { data: { node: { isPinned: boolean | null } } };
  if (current.data.node.isPinned) return;
  if (current.data.node.isPinned !== false) throw new Error("ロードマップのピン留め状態を確認できません。");
  const pinned = api("POST", "graphql", {
    query: "mutation($id: ID!) { pinIssue(input: {issueId: $id}) { issue { isPinned } } }", variables: { id },
  }) as { data: { pinIssue: { issue: { isPinned: boolean } } } };
  if (!pinned.data.pinIssue.issue.isPinned) throw new Error("ロードマップをピン留めできません。権限と空き枠を確認してください。");
}

export function updateRoadmap(api: Api, now: number): void {
  const issues = [...list<Issue>(api, "issues?state=all&sort=created&direction=asc")].filter(i => !i.pull_request);
  // 同じ題や印のある第三者の Issue は書き換えない。作成とピン留めの間で中断しても再利用する。
  const marked = (i: Issue) => i.body?.trimEnd().endsWith(marker);
  const matches = issues.filter(i => i.user?.login === "github-actions[bot]" && (i.title === title || marked(i)));
  const [existing] = matches;
  if (matches.length > 1 || (existing && !marked(existing))) {
    throw new Error("自動更新するロードマップを特定できません。作成者と本文末の印を確認してください。");
  }
  const body = render(api, issues, now);
  const issue = existing
    ? api("PATCH", `issues/${existing.number}`, { title, body, state: "open" }) as Issue
    : api("POST", "issues", { title, body }) as Issue;
  ensurePinned(api, issue.node_id);
  console.log(`ロードマップを更新しました。${base}/issues/${issue.number}`);
}

if (import.meta.main) {
  try {
    if (process.env.GITHUB_ACTIONS !== "true" || process.env.GITHUB_REPOSITORY !== repo
        || process.env.GITHUB_REF !== "refs/heads/main" || !["push", "schedule"].includes(process.env.GITHUB_EVENT_NAME ?? "")) {
      throw new Error("固定 Issue の更新は main の push と定時の workflow だけで実行します。");
    }
    updateRoadmap(github, Date.now());
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
