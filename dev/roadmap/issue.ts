import { github, repo, type Api } from "../roadmap-github.ts";
import { base, development, pages, pinnedIssue, readIssues, roadmap, type Issue } from "./roadmap.ts";

const title = "ロードマップ";
const marker = "<!-- whyline:roadmap -->";

function render(api: Api, issues: Issue[]): string {
  const { stages, progress, open } = roadmap(api, issues);
  const m1 = stages[0];
  const rows = stages.map(({ id, number, goal, closed, total, due }) =>
    `| [M${number}](${base}/milestone/${number}) | ${goal.title}（${id}） | ${goal.status} | ${closed} / ${total} | ${due} |`);
  const children = progress.map(({ name, parent, completed, total }) =>
    `| ${name}（#${parent.number}） | ${completed} / ${total} |`);
  return [
    `[ロードマップを開く](${pages}) — 管理者の番、次に着手できる Issue、依存と週ごとの指標`,
    "", `M1 では ${m1.total} 件のうち ${m1.closed} 件が閉じました。期日は ${m1.due} です。開発者体験は残り ${open} 件です。`,
    "", "<details><summary>段階とスライスの集計</summary>", "",
    "## 本機能", "",
    "| 段階 | GOAL | 状態 | 閉じた Issue / 全件 | 期日 |", "| --- | --- | --- | ---: | --- |", ...rows,
    "", "### M1 のスライス", "", "| 親 Issue | 閉じた子 Issue / 全件 |", "| --- | ---: |", ...children,
    "", "## 開発者体験", "", `[開いている Issue](${base}/milestone/${development}) は ${open} 件です。`,
    "", "</details>", "", "この本文は main の更新時と毎日、自動で書き直します。", "", marker,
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

export function updateRoadmap(api: Api, expected?: number): void {
  const issues = readIssues(api);
  // 同じ題や印のある第三者の Issue は書き換えない。作成とピン留めの間で中断しても再利用する。
  const marked = (i: Issue) => i.body?.trimEnd().endsWith(marker);
  const matches = issues.filter(i => i.user?.login === "github-actions[bot]" && (i.title === title || marked(i)));
  const [existing] = matches;
  if (matches.length > 1 || (existing && !marked(existing)) || (expected && existing?.number !== expected)) {
    throw new Error("自動更新するロードマップを特定できません。作成者と本文末の印を確認してください。");
  }
  const body = render(api, issues);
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
    updateRoadmap(github, pinnedIssue);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
