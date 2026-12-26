import { repo, type Api } from "../roadmap-github.ts";

// 実データと混ざらないよう、2 回分の公開 API 応答を固定する。#108 のマージで #50 が空く。
export const now = Date.parse("2026-12-22T03:00:00Z");
export const earlier = Date.parse("2026-12-21T14:00:00Z");
const hour = (date: string) => `2026-${date}T03:00:00Z`;
const hash = (id: number) => id.toString(16).padStart(40, "0");
const repository_url = `https://api.github.com/repos/${repo}`;
const milestone = (number: number) => number ? { number, due_on: null } : null;

function issue(number: number, title: string, stage = 1, body = "", labels: string[] = [], created_at = hour("12-01"), closed_at: string | null = null) {
  return {
    number, title, repository_url, milestone: milestone(stage), body, labels: labels.map(name => ({ name })),
    created_at, closed_at, state: closed_at ? "closed" : "open", node_id: `I_${number}`, user: { login: "owner" },
  };
}
function pull(number: number, title: string, body: string, merged_at: string | null = null, stage = 0) {
  return {
    number, node_id: `PR_${number}`, title, body, state: merged_at ? "closed" : "open", merged_at, milestone: milestone(stage),
    draft: false, head: { sha: hash(number) }, base: { ref: "main" },
  };
}

export function fixture(prior = false) {
  const children = [[17, 18], [19, 20, 21, 22], [23, 24], [25, 26], [], [27, 28, 29], [30], [31, 32], [33]];
  const names = ["立ち上げ", "変更を試す", "入力を読む", "差分を調べる", "参照を調べる", "判断を記録する", "変更を伝える", "計画を表示する", "週次点検"];
  const parents = names.map((name, i) => issue(8 + i, name, 1, "", [], hour("11-30"), i === 0 || i === 7 ? hour("12-18") : null));
  const issues = [
    ...parents,
    issue(17, "空のリポジトリを作る", 1, "", [], hour("11-30"), hour("12-03")),
    issue(18, "最初の検査を通す", 1, "", [], hour("12-01"), hour("12-03")),
    issue(19, "受け入れテストを足す", 1, "", [], hour("12-08"), hour("12-10")),
    issue(20, "差分の検査を実装する"),
    issue(21, "保留中のテストを区別する", 1, "", ["priority:high"]),
    issue(22, "保留を解除する"),
    issue(23, "入力を検証する", 1, "Blocked by #22, #17"),
    issue(24, "定義を読み込む", 1, "blocked by #23, #21"),
    issue(25, "規則を選ぶ", 1, "Blocked by #26"),
    issue(26, "対象を選ぶ"),
    issue(27, "判断を読み出す"), issue(28, "判断を保存する"), issue(29, "判断を照合する"),
    issue(30, "影響する変更を表示する"),
    issue(31, "目標を一覧にする", 1, "", [], hour("12-14"), hour("12-15")),
    issue(32, "残りの計画を表示する", 1, "", [], hour("12-14"), hour("12-17")),
    issue(33, "週ごとに件数を出す"), issue(43, "M1 を終えてよいかを確かめる"),
    issue(50, "検査時間の推移を表示する", 7, "Blocked by #54", ["priority:high"]),
    issue(51, "長い検査を調べる", 7, "Blocked by #50"),
    issue(52, "レビュー資料を見直す", 7),
    issue(54, "検査時間を記録する", 7, "", ["from:seed"], "2026-12-20T15:00:00Z", prior ? null : "2026-12-21T15:00:00Z"),
    issue(55, "集計の順番を決める", 7, "", ["from:seed"], hour("12-21")),
    issue(60, "集計の対象を決める", 0, "## 結論\n\n週次点検に、保留中の検査も含めますか？\n\n次の段落は非表示。", ["kind:decision"], hour("12-05")),
    issue(61, "見直す資料を選ぶ", 0),
    issue(62, "対象を決める", 0, "", ["kind:decision"], hour("12-02"), "2026-12-13T15:00:00Z"),
    issue(126, "種を昇格させる", 7, "", [], hour("12-01"), hour("12-19")),
    { ...issue(182, "ロードマップ", 0, "<!-- whyline:roadmap -->"), user: { login: "github-actions[bot]" } },
  ];
  const pulls = [
    pull(101, "差分の検査を実装する", "Closes #20"),
    pull(102, "レビュー資料を見直す", "Fixes #52"),
    { ...pull(103, "開発の手順をそろえる", "参考 #51", null, 7), draft: true },
    pull(104, "立ち上げを試す", "Closes #17, closes #18", hour("12-03")),
    pull(105, "受け入れテストを足す", "Closes #19", hour("12-10")),
    pull(106, "目標を一覧にする", "Resolves #31", hour("12-15")),
    pull(107, "計画を表示する", "Fixes #32", hour("12-17")),
    pull(108, "検査時間を記録する", "Closes #54", prior ? null : "2026-12-21T15:00:00Z"),
  ];
  const deps: Record<number, number[]> = { 22: [21], 24: [23], 26: [25], 27: [24], 28: [27], 29: [28], 30: [29], 33: [30], 43: [33, 22] };
  const reviews: Record<number, number[]> = { 104: [1, 1, 2], 105: [], 106: [3], 107: [4, 5], 108: [6] };
  const items = (ids: number[]) => ids.map(id => issues.find(i => i.number === id)!);
  const api: Api = (method, path, input) => {
    if (method === "POST" && path === "graphql") {
      const { query, variables } = input as { query: string; variables: { ids: string[] } };
      if (!query.startsWith("query") || query.includes("mutation")) throw new Error("読み取り以外の GraphQL");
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
    if (path === "issues?state=all&sort=created&direction=asc&per_page=100&page=1") {
      return [...issues, ...pulls.map(p => ({ ...p, pull_request: {} }))];
    }
    if (path === "milestones?state=all&per_page=100&page=1") return Array.from({ length: 7 }, (_, i) => milestone(i + 1));
    if (path === "pulls?state=all&sort=created&direction=asc&per_page=100&page=1") return pulls;
    const id = Number(path.split("/")[1]);
    if (path === `issues/${id}/sub_issues?per_page=100&page=1`) return items(children[id - 8]);
    if (path === `issues/${id}/dependencies/blocked_by?per_page=100&page=1`) return items(deps[id] ?? []);
    if (path === `pulls/${id}/reviews?per_page=100&page=1`) return reviews[id].map(v => ({
      state: "COMMENTED", commit_id: hash(v), submitted_at: pulls.find(p => p.number === id)!.merged_at,
    }));
    if (path.startsWith("commits/")) {
      const pr = pulls.find(p => path === `commits/${p.head.sha}/statuses?per_page=100&page=1`);
      if (pr) return [{ context: "cross-review", state: pr.number === 102 ? "success" : "failure" },
        { context: "cross-review", state: "success" }];
    }
    if (path === "pulls/102") return { ...pulls[1], mergeable_state: "clean", mergeable: true };
    throw new Error(`未定義の API ${path}`);
  };
  return { api, issues, pulls, deps };
}
