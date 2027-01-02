import { github, type Api } from "../../modules/github/api.ts";
import { checkRoadmapSource } from "../../modules/github/ci.ts";
import type { Issue } from "../../modules/github/responses.ts";
import { webUrl } from "../../modules/github/web.ts";
import { development, pages, pinnedIssue, readIssues, roadmap } from "../../modules/roadmap/public.ts";

const title = "ロードマップ";
const marker = "<!-- whyline:roadmap -->";

/** 進行中の目的だけの件数と期日。終わった目的の期日は、過ぎると遅れに見えるので書かない。 */
export function underway(stages: ReturnType<typeof roadmap>["stages"]): string {
  return stages.filter(s => s.goal.status === "active").map(({ code, total, closed, due }) =>
    `${code} では ${total} 件のうち ${closed} 件が閉じました。${due === "未定" ? "" : `期日は ${due} です。`}`).join("");
}

function render(api: Api, issues: Issue[]): string {
  const { stages, progress, open } = roadmap(api, issues);
  const rows = stages.map(({ id, code, number, goal, closed, total, due }) =>
    `| [${code}](${webUrl}/milestone/${number}) | ${goal.title}（${id}） | ${goal.status} | ${closed} / ${total} | ${due} |`);
  const children = progress.map(({ name, parent, completed, total }) =>
    `| ${name}（#${parent.number}） | ${completed} / ${total} |`);
  return [
    `[ロードマップを開く](${pages}) — 管理者の対応待ち、次に着手できる Issue、依存と週ごとの指標`,
    "", `${underway(stages)}開発者体験は残り ${open} 件です。`,
    "", "<details><summary>段階とスライスの集計</summary>", "",
    "## 本機能", "",
    "| 段階 | GOAL | 状態 | 閉じた Issue / 全件 | 期日 |", "| --- | --- | --- | ---: | --- |", ...rows,
    "", "### M1 のスライス", "", "| 親 Issue | 閉じた子 Issue / 全件 |", "| --- | ---: |", ...children,
    "", "## 開発者体験", "", `[開いている Issue](${webUrl}/milestone/${development}) は ${open} 件です。`,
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
  console.log(`ロードマップを更新しました。${webUrl}/issues/${issue.number}`);
}

if (import.meta.main) {
  try {
    checkRoadmapSource(process.env);
    updateRoadmap(github, pinnedIssue);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
