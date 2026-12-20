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
type Pull = { number: number; merged_at: string | null; updated_at: string; milestone: Milestone | null };
type Goal = { status: string; title: string; due?: string };

// REQ-qprx（残りの計画を表示する）が入ったら、その出力に切り替える。
function readGoals(): Record<string, Goal> {
  return JSON.parse(execFileSync("cue", ["export", "ledger/goals.cue", "-e", "nodes"], {
    encoding: "utf8", timeout: 15_000,
  }));
}

function missing(label: string, numbers: Set<number>): string {
  // タイトルや本文を展開せず、該当する PR へ直接移れるようにする。
  const links = [...numbers].sort((a, b) => b - a).map(n => `[#${n}](${base}/pull/${n})`);
  return `- ${label}（${links.length} 件）　${links.join("、") || "なし"}`;
}

function recent(api: Api, now: number, open: Set<number>): string[] {
  const product = { name: "本機能", week: 0, fortnight: 0 };
  const dev = { name: "開発者体験", week: 0, fortnight: 0 };
  const merged = new Set<number>();
  let other = 0;
  // マージ時刻で数える。更新時刻が期間外に入れば、それ以降のページにも対象はない。
  for (const pr of list<Pull>(api, "pulls?state=closed&sort=updated&direction=desc")) {
    if (Date.parse(pr.updated_at) < now - 14 * day) break;
    // 一覧を読む間に閉じた PR を両方の欄に載せない。
    open.delete(pr.number);
    if (!pr.merged_at) continue;
    const age = now - Date.parse(pr.merged_at);
    if (!Number.isFinite(age) || age < 0 || age > 14 * day) continue;
    if (pr.milestone === null && age <= day) merged.add(pr.number);
    const n = pr.milestone?.number;
    const stream = n === development ? dev : n && n <= goals.length ? product : undefined;
    if (!stream) { other++; continue; }
    stream.fortnight++;
    if (age >= 7 * day) continue;
    stream.week++;
  }
  const streams = [product, dev];
  return [
    "## マイルストーンがない PR", "",
    missing("開いている PR", open),
    missing("直近 24 時間にマージした PR", merged), "",
    ...(open.size || merged.size ? ["各 PR を開き、該当するマイルストーンを付けてください。", ""] : []),
    "## マージした PR", "",
    ...streams.filter(s => !s.week).map(s => `> **${s.name}で 7 日以上、マージした PR がありません。**\n`),
    `直近 14 日にマージした PR（${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC 時点）`,
    "",
    "| ストリーム | 14 日間 | うち直近 7 日間 |",
    "| --- | ---: | ---: |",
    ...streams.map(s => `| ${s.name} | ${s.fortnight} 件 | ${s.week} 件 |`),
    ...(other ? ["", `このほかに M1〜M6・開発者体験のマイルストーンがない PR が ${other} 件あります。`] : []),
  ];
}

function render(api: Api, issues: Issue[], now: number, missingOpen: Set<number>): string {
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
    ...recent(api, now, missingOpen), "", "## 本機能", "",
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
  // Issues API は PR も返す。開いた PR の付け忘れだけ拾い、Issue の集計・更新先からは除く。
  const issues: Issue[] = [];
  const missingOpen = new Set<number>();
  for (const item of list<Issue>(api, "issues?state=all&sort=created&direction=asc")) {
    if (!item.pull_request) issues.push(item);
    else if (item.state === "open" && item.milestone === null) missingOpen.add(item.number);
  }
  // 同じ題や印のある第三者の Issue は書き換えない。作成とピン留めの間で中断しても再利用する。
  const marked = (i: Issue) => i.body?.trimEnd().endsWith(marker);
  const matches = issues.filter(i => i.user?.login === "github-actions[bot]" && (i.title === title || marked(i)));
  const [existing] = matches;
  if (matches.length > 1 || (existing && !marked(existing))) {
    throw new Error("自動更新するロードマップを特定できません。作成者と本文末の印を確認してください。");
  }
  const body = render(api, issues, now, missingOpen);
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
