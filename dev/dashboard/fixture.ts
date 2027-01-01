import { repo, repositoryUrl as repository_url, type Api } from "../github/api.ts";
import type { GitHubPull } from "../github/responses.ts";
import { readAssignments } from "./assignments.ts";
import { requirements, type Project, type Requirement } from "./progress.ts";

// 実データと混ざらないよう、公開 API の応答を固定する。#108 のマージで #54 が閉じ、#50 が空く。
export const now = Date.parse("2026-12-22T03:00:00Z");
const hour = (date: string) => `2026-${date}T03:00:00Z`;
const hash = (id: number) => id.toString(16).padStart(40, "0");
const milestone = (number: number) => number ? { number, title: `M${number}`, due_on: null } : null;

function issue(number: number, title: string, stage = 1, body = "", labels: string[] = [], created_at = hour("12-01"), closed_at: string | null = null) {
  return {
    number, title, repository_url, milestone: milestone(stage), body, labels: labels.map(name => ({ name })),
    created_at, closed_at, state: closed_at ? "closed" : "open", node_id: `I_${number}`, user: { login: "owner" },
  };
}
function pull(number: number, title: string, body: string, merged_at: string | null = null, stage = 0): GitHubPull {
  return {
    number, node_id: `PR_${number}`, title, body: `## 対象の Issue\n\n${body}\n\n## 判断してほしいこと\n\n- マージしてよいか：よい`, updated_at: hour("12-20"), state: merged_at ? "closed" : "open", merged_at, milestone: milestone(stage), labels: [],
    draft: false, head: { sha: hash(number) }, base: { ref: "main", sha: hash(0) },
  };
}

export function fixture() {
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
    issue(54, "検査時間を記録する", 7, "", ["from:seed"], "2026-12-20T15:00:00Z", "2026-12-21T15:00:00Z"),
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
    pull(108, "検査時間を記録する", "Closes #54", "2026-12-21T15:00:00Z"),
  ];
  const deps: Record<number, number[]> = { 22: [21], 24: [23], 26: [25], 27: [24], 28: [27], 29: [28], 30: [29], 33: [30], 43: [33, 22] };
  const reviews: Record<number, number[]> = { 104: [1, 1, 2], 105: [], 106: [3], 107: [4, 5], 108: [6] };
  const result = responses(issues, pulls, children, deps, reviews);
  for (const [number, state] of result.evidence) {
    if (number !== 102) state.node.statusCheckRollup.state = "FAILURE";
  }
  return result;
}

// 管理者の対応待ちは判断 2 件とマージ 2 件。M2 は未完了と完了、M3 は完了のみ、M1.5 と M4 は Issue なし。
export function mapFixture() {
  const f = fixture();
  f.evidence.get(101)!.node.statusCheckRollup.state = "SUCCESS";
  f.issues.push(
    issue(63, "状態の `status` を**必須**にする", 2,
      "## 判断\n\n[定義](docs) の `status` を**必須**にしますか？", ["kind:decision"]),
    issue(64, "状態の名前をそろえる", 2, "", [], hour("12-01"), hour("12-15")),
    issue(66, "見直しの間隔を決める", 3, "", [], hour("12-01"), hour("12-14")),
    issue(67, "**例**の [項目](docs) と `<input>` と <em>文字</em>", 5),
    issue(68, "検査の追加を試す", 6),
  );
  f.pulls[0].title = "`check` で [差分](docs) を**検査**する";
  const counts: [string, number, number][] = [
    ["GOAL-9bj3", 19, 39], ["GOAL-d61y", 0, 2], ["GOAL-m483", 0, 16], ["GOAL-1vh3", 0, 11],
    ["GOAL-ajzv", 0, 11], ["GOAL-wcvg", 0, 3], ["GOAL-hnsk", 0, 8],
  ];
  const project: Project = {
    head: hash(205), commands: ["init", "check", "query", "test"],
    assignments: readAssignments(),
    // 実際の目的が完了しても、同じ例を使う。
    goalStatus: { "GOAL-9bj3": "active", "GOAL-d61y": "planned", "GOAL-m483": "planned" },
    history: { date: "2026-12-22", past: [], truncated: false },
    limits: [
      { name: "AGENTS.md", points: [
        { date: "2026-12-18", value: 146 }, { date: "2026-12-20", value: 58, limit: 60 }, { date: "2026-12-22", value: 60, limit: 60 }] },
      { name: "検査の判定ロジック（L1）", points: [
        { date: "2026-12-18", value: 70 }, { date: "2026-12-20", value: 90, limit: 300 }, { date: "2026-12-22", value: 124, limit: 300 }] },
    ],
    requirements: counts.flatMap(([goal, tested, length], stage) => Array.from({ length }, (_, i): Requirement => ({
      id: `REQ-${stage}${String(i).padStart(3, "0")}`, goal, statement: `${goal} の要件 ${i + 1}`,
      state: i < tested ? "tested" : stage ? "planned" : "untested",
      files: i < tested ? [`acceptance/REQ-${stage}${String(i).padStart(3, "0")}.test.ts`] : [],
    }))),
  };
  return { ...f, project };
}

// 同じマスに別の目的と状態を混ぜる。M4 は Issue のない目的、REQ-zzzz は表にない要件。
export function capabilityFixture() {
  const f = mapFixture();
  const active = "GOAL-9bj3", planned = "GOAL-m483", empty = "GOAL-ajzv";
  const req = (statement: string, goal = active, verify: "manual" | "rule" | "test" = "test") =>
    ({ kind: "Req", goal, statement, verify } as const);
  const items = {
    [active]: { kind: "Goal", status: "active", confirmed: ["REQ-bt3z", "REQ-qprx"] },
    [planned]: { kind: "Goal", status: "planned", confirmed: ["REQ-amv5"] },
    [empty]: { kind: "Goal", status: "planned" },
    "GOAL-d61y": { kind: "Goal", status: "planned" },
    "SPEC-2cmn": req("同じ差分で両方のパスを変えたことを検出する"),
    "REQ-mmw4": req("循環を検出する", active, "rule"),
    "REQ-26ed": req("状態遷移を読み取る", planned),
    "REQ-f8py": req("テストのない要件を検出する", active, "rule"),
    "REQ-bt3z": req("初期化した状態を読む", active, "manual"),
    "REQ-amv5": req("別の目的にだけ記録がある", active, "manual"),
    "REQ-vvf7": req("まだ記録がない", active, "manual"),
    "REQ-qprx": req("記録があっても実装待ち", active, "manual"),
    "REQ-w9qt": req("雛形に設定をコピーしない"),
    "REQ-jv5k": req("手作業で確かめる", empty, "manual"),
    "REQ-6v0f": req("出力だけで次にすることが分かる", "GOAL-d61y"),
    "REQ-zzzz": req("割り当てのない例 <script> & \"引用\""),
  } as const;
  f.project.requirements = requirements({ items, waiting: { "REQ-f8py": true, "REQ-qprx": true } }, [
    "acceptance/SPEC-2cmn.mixed-change.test.ts", "rules/SPEC-2cmn.mixed-change.rq",
    "rules/REQ-mmw4.decision-cycle.rq", "rules/REQ-f8py.unverified.rq",
  ], "Usage: whyline init | whyline check", f.project.assignments);
  return f;
}

// ページの生成日はコミットの翌日。7 日前は 12/20。途中の 1 日だけ読めない。
export const burnupTime = Date.parse("2026-12-28T00:01:00+09:00");
export function burnupFixture() {
  const f = capabilityFixture();
  const point = (date: string, counted: number, reqTotal: number) =>
    ({ date, goals: new Map([["GOAL-9bj3", { counted, reqTotal }]]) });
  f.project.history = {
    date: "2026-12-27", truncated: false,
    past: [point("2026-12-18", 1, 8), point("2026-12-20", 2, 11), { date: "2026-12-21", goals: null },
      point("2026-12-23", 4, 10), point("2026-12-26", 2, 9)],
  };
  return f;
}

// #204 の 12/26 17:35 JST。該当する Issue、PR と判定に使う応答の項目だけを再現する。
export const december26 = Date.parse("2026-12-26T17:35:00+09:00");
export function decemberFixture() {
  const issues = [
    issue(4, "paths.cue の残りの論点", 2, "", ["kind:deferred"]),
    issue(5, "検査側と実装側の分け方", 1, "", ["kind:deferred"]),
    issue(6, "ワークフローから呼ぶファイルの扱い", 1, "", ["kind:deferred"]),
    issue(7, "モジュールごとの変更量の通知", 3, "", ["kind:deferred"]),
    ...Array.from({ length: 9 }, (_, i) => issue(i + 8, `スライスの親 #${i + 8}`)),
    issue(40, "ツールごとに権限の種類を宣言させ、行数と実行時間の上限を検査する（S6-1）"),
    issue(65, "要求とモジュールの対応表の点検", 7),
    issue(127, "ロードマップを生成し、GitHub Pages に出す", 7),
    issue(151, "レビューに観点の外の枠と観点の欄を足す", 7),
    issue(194, "評価できない場合を一覧にして印を付ける（SPEC-zdez）", 7, "着手の前に、管理者が印を確かめる。", ["kind:decision"], hour("12-26")),
  ];
  const pulls = [
    { ...pull(103, "要求と設計の対応を点検する Skill を追加する", "Closes #65"), draft: true,
      head: { sha: "c824d0702e4b6f1ab2a5316a3f12377480cc8350" } },
    { ...pull(188, "固定 Issue と同じ集計から GitHub Pages 用のロードマップを生成する", "Closes #127"),
      head: { sha: "d8d190da145dd078fb8eb77ffeb975cb80fe8c83" } },
    { ...pull(189, "検査の担当のレビューに観点の外の節と観点の欄を必須にする", "Closes #151"),
      head: { sha: "af9f4e38458a3f5d1d4732c289509ba167ccfffd" } },
    { ...pull(195, "ツールのカテゴリーと権限を7種にそろえる（REQ-ndrt）", "Refs #40（REQ-ndrt のみ。SPEC-tbfe が残ります）"),
      head: { sha: "d134732bbef71291e910608c86433983e3021055" } },
  ];
  const children = Array.from({ length: 9 }, (_, i) => i === 8 ? [40] : []);
  const result = responses(issues, pulls, children, {}, {});
  result.evidence.get(188)!.reviews[0].commit_id = "851deba8adeadc9e423556fe66125eb5c803d28a";
  result.evidence.get(189)!.files[0].filename = "dev/weekly-viewpoints.ts";
  result.evidence.get(195)!.files[0].filename = "src/tools/test.ts";
  result.evidence.get(195)!.artifacts = [];
  return result;
}

// #548 の 2026-12-30 16 時ごろに開いていた 8 本。作業中の理由は #486 と #494 だけを写し、ほかは修正待ちで代える。
export function december30Fixture() {
  const parents = Array.from({ length: 9 }, (_, i) => issue(i + 8, `スライスの親 #${i + 8}`));
  const pulls = [
    pull(463, "配布ファイルも一緒にコミットする", "Refs #8"),
    pull(465, "最初の検査が型エラーで止まらない設定を加える", "Refs #8"),
    pull(484, "whyline init が PR ごとの検査を設定する", "Refs #8"),
    pull(486, "週次の点検の記録を圧縮する", "Refs #8"),
    pull(491, "編集の直後に違反と直し方を知らせる", "Refs #8"),
    pull(494, "呼び出すファイルをシェルの構文どおりに読み取る", "Refs #8"),
    pull(545, "確認の方法を test と manual だけにする", "Refs #8"),
    pull(547, "GitHub Release から入れると決める", "Refs #8"),
  ];
  const at = (number: number) => pulls.find(p => p.number === number)!;
  for (const number of [484, 486]) at(number).body = at(number).body!.replace("マージしてよいか：よい", "マージしてよいか：まだ");
  at(484).body += "\n- 先に入れる PR：#463 と #465";
  const result = responses(parents, pulls, Array.from({ length: 9 }, () => []), {}, {});
  for (const number of [463, 465, 491]) result.evidence.get(number)!.reviews[0].state = "CHANGES_REQUESTED";
  const failed = result.evidence.get(494)!.node.statusCheckRollup;
  failed.state = "FAILURE";
  failed.contexts.nodes[0].conclusion = "FAILURE";
  return result;
}

// #225 のレビュー時点で、現 head には自動レビューの要約だけがあり、#220 には本文のない返信もある。
export function inspectionFixture() {
  const issues = [
    ...Array.from({ length: 9 }, (_, i) => issue(i + 8, `スライスの親 #${i + 8}`)),
    issue(26, "whyline route の判定"), issue(218, "初期化直後の受け入れテスト"),
  ];
  const pulls = [
    { ...pull(216, "whyline route の区分の決め方をテストで固定する", "Refs #26（実装の PR で閉じる）"),
      head: { sha: "d1f396785296939a0136b9e6dfcba692899a1976" } },
    { ...pull(220, "whyline init した直後の検査に受け入れテストを足す", "Refs #218"),
      head: { sha: "4ff0de5365b6e75cacbd770b3cdc45240eda5591" } },
  ];
  const result = responses(issues, pulls, Array.from({ length: 9 }, (_, i) => i === 2 ? [26] : []), {}, {});
  for (const { number, head } of pulls) {
    const e = result.evidence.get(number)!;
    const count = number === 216 ? 5 : 2;
    e.node.commits.totalCount = count;
    e.commits = Array.from({ length: count }, (_, i) => ({
      sha: i === count - 1 ? head.sha : hash(i), parents: [{}], commit: { author: { email: "noreply@anthropic.com" } },
    }));
    e.reviews = number === 216 ? [] : [{ ...e.reviews[0], body: "" }];
    e.comments.push({ user: { login: "chatgpt-codex-connector[bot]" },
      body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${head.sha}","has_unresolved_findings":false,"status":"completed"}} -->` });
    e.files[0].filename = "ledger/specs.cue";
  }
  return result;
}

function responses(issues: ReturnType<typeof issue>[], pulls: ReturnType<typeof pull>[], children: number[][],
    deps: Record<number, number[]>, reviews: Record<number, number[]>) {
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
      node, files: [{ filename: "dev/dashboard/data.ts", status: "modified" }],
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
    if (path === `issues/${id}/sub_issues?per_page=100&page=1`) return items(children[id - 8]);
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
