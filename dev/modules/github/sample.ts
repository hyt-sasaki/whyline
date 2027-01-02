import { repo, repositoryUrl as repository_url, type Api } from "./api.ts";
import type { GitHubPull } from "./responses.ts";

// テストで使う、GitHub の応答のサンプル。実データと混ざらないよう、公開 API の応答を固定する。
export const hour = (date: string) => `2026-${date}T03:00:00Z`;
export const hash = (id: number) => id.toString(16).padStart(40, "0");
const milestone = (number: number) => number ? { number, title: `M${number}`, due_on: null } : null;

export function issue(number: number, title: string, stage = 1, body = "", labels: string[] = [], created_at = hour("12-01"), closed_at: string | null = null) {
  return {
    number, title, repository_url, milestone: milestone(stage), body, labels: labels.map(name => ({ name })),
    created_at, closed_at, state: closed_at ? "closed" : "open", node_id: `I_${number}`, user: { login: "owner" },
  };
}
export function pull(number: number, title: string, body: string, merged_at: string | null = null, stage = 0): GitHubPull {
  return {
    number, node_id: `PR_${number}`, title, body: `## 対象の Issue\n\n${body}\n\n## 判断してほしいこと\n\n- マージしてよいか：よい`, updated_at: hour("12-20"), state: merged_at ? "closed" : "open", merged_at, milestone: milestone(stage), labels: [],
    draft: false, head: { sha: hash(number) }, base: { ref: "main", sha: hash(0) },
  };
}

/** Issue と PR から、読み取りの API の代わりを作る。検査とレビューは、どの PR も済んでいる。 */
export function responses(issues: ReturnType<typeof issue>[], pulls: ReturnType<typeof pull>[], children: Record<number, number[]> = {},
    deps: Record<number, number[]> = {}, reviews: Record<number, number[]> = {}) {
  const evidence = new Map(pulls.map(pr => {
    const oid = pr.head.sha;
    const pageInfo = { hasNextPage: false, endCursor: null as string | null };
    const node = {
      number: pr.number, repository: { nameWithOwner: repo }, headRefOid: oid,
      statusCheckRollup: {
        state: "SUCCESS", commit: { oid }, contexts: { pageInfo: { ...pageInfo }, nodes: [
          { __typename: "CheckRun", name: "check", status: "COMPLETED", conclusion: "SUCCESS" },
          { __typename: "StatusContext", context: "cross-review", state: "SUCCESS" },
          { __typename: "StatusContext", context: "review-route", state: "SUCCESS" },
        ] },
      },
      commits: { totalCount: 1 },
      reviewThreads: { pageInfo, nodes: [{ isResolved: true }] },
    };
    return [pr.number, {
      node, files: [{ filename: "dev/tasks/dashboard/data.ts", status: "modified" }],
      commits: [{ sha: oid, parents: [{}], commit: { author: { email: "author@example.invalid" } } }],
      reviews: [{ state: "COMMENTED", commit_id: oid, user: { login: repo.split("/")[0] },
        body: "検査の担当のレビュー\n\n<!-- review-verdict: merge -->" }],
      comments: [] as { user: { login: string }; body: string }[],
      artifacts: ["verification", "explainer"].map(name => ({ name, commit_oid: oid as string | null })),
    }];
  }));
  const items = (ids: number[]) => ids.map(id => issues.find(i => i.number === id)!);
  const checkRun = {
    app: { slug: "github-actions" }, name: "check", status: "completed",
    conclusion: "success", completed_at: "2026-12-22T02:18:00Z",
  };
  const api: Api = (method, path, input) => {
    if (method === "POST" && path === "graphql") {
      const { query, variables } = input as { query: string; variables: { ids: string[]; id?: string } };
      if (!query.startsWith("query") || query.includes("mutation")) throw new Error("読み取り以外の GraphQL");
      if (variables.id) {
        const pr = pulls.find(p => p.node_id === variables.id)!;
        return { data: { node: evidence.get(pr.number)!.node } };
      }
      return { data: { nodes: variables.ids.map(nodeId => {
        const pr = pulls.find(p => p.node_id === nodeId)!;
        return {
          number: pr.number, repository: { nameWithOwner: repo },
          reviews: { pageInfo: { hasNextPage: false }, nodes: reviews[pr.number].map(v => ({
            state: "COMMENTED", commit: { oid: hash(v) }, submittedAt: pr.merged_at,
          })) },
        };
      }) } };
    }
    if (method !== "GET") throw new Error(`読み取り以外の呼び出し ${method}`);
    if (!path) return { full_name: repo, visibility: "public", private: false };
    if (/^commits\/[0-9a-f]{40}\/check-runs\?check_name=check&filter=latest&per_page=100$/.test(path)) {
      return { total_count: 1, check_runs: [{ ...checkRun, head_sha: path.split("/")[1] }] };
    }
    if (path === "issues?state=all&sort=created&direction=asc&per_page=100&page=1") {
      return [...issues, ...pulls.map(p => ({ ...p, pull_request: {} }))];
    }
    if (path === "milestones?state=all&per_page=100&page=1") return Array.from({ length: 8 }, (_, i) => milestone(i + 1));
    if (path === "pulls?state=all&sort=created&direction=asc&per_page=100&page=1") return pulls;
    const id = Number(path.split("/")[1]);
    if (path === `issues/${id}/sub_issues?per_page=100&page=1`) return items(children[id] ?? []);
    if (path === `issues/${id}/dependencies/blocked_by?per_page=100&page=1`) return items(deps[id] ?? []);
    if (path === `issues/${id}/comments?per_page=100&page=1`) return evidence.get(id)!.comments;
    if (reviews[id] && path === `pulls/${id}/reviews?per_page=100&page=1`) return reviews[id].map(v => ({
      state: "COMMENTED", commit_id: hash(v), submitted_at: pulls.find(p => p.number === id)!.merged_at,
    }));
    const pr = pulls.find(p => p.number === id);
    if (pr && path.startsWith("pulls/")) {
      const state = evidence.get(id)!;
      if (path === `pulls/${id}`) return { ...pr, mergeable_state: "clean", mergeable: true, changed_files: state.files.length };
      if (path === `pulls/${id}/commits?per_page=100&page=1`) return state.commits;
      if (path === `pulls/${id}/reviews?per_page=100&page=1`) return state.reviews;
      if (path === `pulls/${id}/files?per_page=100&page=1`) return state.files;
      if (path === `pulls/${id}/artifacts?commit_oid=${pr.head.sha}`) return state.artifacts;
    }
    throw new Error(`未定義の API ${path}`);
  };
  return { api, issues, pulls, deps, evidence, checkRun };
}
