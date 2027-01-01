import assert from "node:assert/strict";
import { test } from "node:test";
import { requiredSources } from "../../.github/workflows/required-checks.ts";
import { repo, type Api } from "../github/api.ts";
import { pull as openPull, responses } from "../github/sample.ts";
import { merge, select } from "./auto-merge.ts";
import { mergeTarget, type Completion } from "./merge-target.ts";
import { autoRoute } from "./review-route.ts";

const required = requiredSources();
const other = "d".repeat(40);
const start = (name: string) => ["POST", `actions/workflows/${name}/dispatches`, { ref: "main" }];
const close = (number: number) => ["PATCH", `issues/${number}`, { state: "closed" }];
// ページとロードマップは Issue の開閉を読むので、閉じたあとに起動する。
const after = [start("check.yml"), close(30), start("dashboard.yml"), start("roadmap.yml")];

function ready() {
  // 検査とレビューが済んだ PR から始め、GitHub 上の 1 条件だけを変える。
  const pr = openPull(102, "レビュー資料を見直す", "Fixes #52");
  const board = responses([], [pr]);
  const { number, head: { sha: head }, base: { sha: base } } = pr;
  const target = { number, head };
  const candidate = { ...target, main: base };
  const repository = { id: 42, full_name: repo };
  const source = { number, head: { sha: head, ref: "topic", repo: { ...repository } },
    base: { sha: base, ref: "main", repo: { ...repository } } };
  const event: Completion = {
    action: "completed", repository,
    workflow_run: { id: 85, path: ".github/workflows/check.yml", event: "pull_request", conclusion: "success",
      head_sha: head, head_branch: "topic", head_repository: { ...repository }, pull_requests: [source] },
  };
  const facts = board.evidence.get(number)!;
  facts.files[0].filename = "README.md";
  const pull = {
    ...pr, ...structuredClone(source), mergeable: true, mergeable_state: "clean", changed_files: 1,
    labels: [{ name: "review:read-all" }],
    body: "## 判断してほしいこと\n\n- マージしてよいか：よい\n- 先に入れる PR：#101 と #103\n" +
      "- 決めてほしいこと、後に回したこと：なし\n\n## 対象の Issue\nCloses #30",
  };
  const route = { context: "review-route", state: "success", creator: { login: "github-actions[bot]" },
    description: "読まずにマージ：集計対象の差分は 0 行です。",
    target_url: `https://github.com/${repo}/compare/main...${head}#main-pr-${number}` };
  const cross = { ...route, context: "cross-review", target_url: `https://github.com/${repo}/actions/runs/85` };
  const state = {
    event, run: event.workflow_run, source, target, candidate, pull, facts, route, cross, statuses: [route, cross],
    open: [source], ref: { object: { sha: base } }, pending: 0, unmerged: 0, late: {}, result: { merged: true, sha: other },
    issues: {} as Record<string, object>, writes: [] as unknown[][], fail: [""],
  };
  let reads = 0;
  const api: Api = (method, path, data) => {
    if (method !== "GET" && path !== "graphql") state.writes.push([method, path, data]);
    if (state.fail.includes(path)) throw new Error("HTTP 403");
    if (path === `pulls/${number}/merge`) return state.result;
    if (path === `pulls/${number}`) return ++reads >= 3 ? { ...pull, ...state.late } : structuredClone(pull);
    if (path === "pulls/101" || path === "pulls/103") {
      const id = Number(path.slice(6));
      return { number: id, state: id === state.pending ? "open" : "closed",
        merged_at: id === state.pending || id === state.unmerged ? null : "2026-12-20T00:00:00Z" };
    }
    if (path === "git/ref/heads/main") return state.ref;
    if (path === "pulls?state=open&base=main&per_page=100&page=1") return state.open;
    if (path === `commits/${head}/statuses?per_page=100&page=1`) return state.statuses;
    if (path.startsWith("actions/workflows/")) return;
    if (path.startsWith("issues/") && path.split("/").length === 2) return { state: "open", ...state.issues[path.slice(7)] };
    return board.api(method, path, data);
  };
  return { api, state, attempt: () => merge(api, candidate, required) };
}

type State = ReturnType<typeof ready>["state"];
const bottom = { id: 10, base: { ref: "main" }, position: 1, size: 3 };
const apply: [string, (s: State) => void][] = [
  ["fork", s => { s.pull.head.repo.full_name = "other/fork"; }],
  ["異なる base リポジトリ", s => { s.pull.base.repo.full_name = "other/fork"; }],
  ["main 以外", s => { s.pull.base.ref = "other"; }],
  ["Stacked PR の一番下", s => { s.pull.stack = bottom; }],
  ["fork の ID", s => { s.pull.head.repo.id++; }],
  ["head が更新された", s => { s.pull.head.sha = other; }],
  ["PR 番号違い", s => { s.pull.number++; }],
  ["closed", s => { s.pull.state = "closed"; }],
  ["draft", s => { s.pull.draft = true; }],
  ["gate-override", s => { s.pull.labels.push({ name: "Gate-Override" }); }],
  ["判断欄なし", s => { s.pull.body = "Closes #30"; }],
  ["マージしてよいかが「まだ」", s => { s.pull.body = s.pull.body.replace("：よい", "：まだ。確認中です。"); }],
  ["マージしてよいかが空欄", s => { s.pull.body = s.pull.body.replace("：よい", "："); }],
  ["未決の質問", s => { s.pull.body = s.pull.body.replace("なし", "なし。公開範囲は要相談"); }],
  ["判断が 2 つ", s => { s.pull.body = s.pull.body.replace("なし", "なし\n- 決めてほしいこと：要確認"); }],
  ["先に入れる PR の記入漏れ", s => { s.pull.body = s.pull.body.replace("#101 と #103", ""); }],
  ["先に入れる 1 本目が open", s => { s.pending = 101; }],
  ["先に入れる 2 本目が open", s => { s.pending = 103; }],
  ["先に入れる 1 本目がマージされずに閉じた", s => { s.unmerged = 101; }],
  ["先に入れる 2 本目がマージされずに閉じた", s => { s.unmerged = 103; }],
  ["ラベルだけ", s => { s.pull.labels[0].name = "review:auto-merge"; s.statuses.shift(); }],
  ["古い成功", s => { s.statuses.unshift({ ...s.route, state: "error" }); }],
  ["判定の書き手違い", s => { s.route.creator.login = "other"; }],
  ["別の PR の判定", s => { s.route.target_url = s.route.target_url.replace("pr-102", "pr-101"); }],
  ["別の行き先での判定", s => { s.route.target_url = s.route.target_url.replace("main", "other"); }],
  ["別の head の判定", s => { s.route.target_url = s.route.target_url.replace(s.target.head, other); }],
  ["リンクのない判定", s => { s.route.target_url = ""; }],
  ["理由なし", s => { s.route.description = "読まずにマージ："; }],
  ["全部読む", s => { s.route.description = "全部読む：.github/"; }],
  ["新しい名前で、理由なし", s => { s.route.description = "ずれだけ見る："; }],
  ["新しい名前の、差分を読む", s => { s.route.description = "差分を読む：dev/kit-tests/"; }],
  ["新しい名前の、要点を読む", s => { s.route.description = "要点を読む：src/"; }],
  ["要求とテスト", s => { s.route.description = "要求とテストの差分だけ読む：ledger/"; }],
  ["必須の check がない", s => { s.facts.node.statusCheckRollup.contexts.nodes.shift(); }],
  ["相互レビューがない", s => { s.facts.node.statusCheckRollup.contexts.nodes.pop(); }],
  ["check が失敗", s => { s.facts.node.statusCheckRollup.contexts.nodes[0].conclusion = "FAILURE"; }],
  ["相互レビュー判定が失敗", s => { s.facts.node.statusCheckRollup.contexts.nodes[1].state = "FAILURE"; }],
  ["検査対象違い", s => { s.facts.node.statusCheckRollup.commit.oid = other; }],
  ["古いレビュー", s => { s.facts.reviews[0].commit_id = other; }],
  ["指摘あり", s => { s.facts.reviews[0].body = s.facts.reviews[0].body.replace("merge", "fix"); }],
  ["未解決", s => { s.facts.node.reviewThreads.nodes[0].isResolved = false; }],
  ["現 head の資料なし", s => { s.facts.artifacts[1].commit_oid = other; }],
  ["ファイル数が合わない", s => { s.pull.changed_files++; }],
  ["再判定の後に main が進んだ", s => { s.ref.object.sha = other; }],
  ["直前に push", s => { s.late = { head: { ...s.pull.head, sha: other } }; }],
  ["直前に行き先を変更", s => { s.late = { base: { ...s.pull.base, ref: "other" } }; }],
  ["直前に Stacked PR に加わった", s => { s.late = { stack: bottom }; }],
  ["直前に本文を変更", s => { s.late = { body: s.pull.body + "\n変更" }; }],
  ["直前に gate-override", s => { s.late = { labels: [{ name: "gate-override" }] }; }],
  ["直前に下書き", s => { s.late = { draft: true }; }],
  ["直前に競合", s => { s.late = { mergeable: false }; }],
  ["直前に検査待ち", s => { s.late = { mergeable_state: "blocked" }; }],
];
for (const [name, change] of apply) {
  test(`マージを要求せず、PR に書き込まない（${name}）`, () => {
    const { state, attempt } = ready();
    change(state);
    assert.match(attempt(), /^[^\r\n]+$/);
    assert.deepEqual(state.writes, []);
  });
}

test("ラベルにかかわらず、判定した head だけをマージしてから Issue を閉じ、main の検査と更新を起動する", async () => {
  const { api, state, attempt } = ready();
  assert.deepEqual(await select(api, state.event), state.target);
  assert.match(attempt(), /マージし/);
  assert.deepEqual(state.writes, [["PUT", "pulls/102/merge", { sha: state.target.head }], ...after]);
});

test("PR の base.sha が古くても、再判定した main が変わっていなければマージする", async () => {
  const { api, state: s, attempt } = ready();
  s.source.base.sha = s.pull.base.sha = other;
  assert.notEqual(s.candidate.main, s.pull.base.sha);
  assert.deepEqual(await select(api, s.event), s.target);
  assert.match(attempt(), /マージし/);
  assert.deepEqual(s.writes, [["PUT", "pulls/102/merge", { sha: s.target.head }], ...after]);
});

test("check と並行する区分の発行を待つ。時間内に届かなければ見送る", async () => {
  const { api, state } = ready();
  state.statuses.shift();
  let waits = 0;
  const run = () => select(api, state.event, () => {
    if (++waits === 2) state.statuses.unshift(state.route);
    return Promise.resolve();
  });
  assert.deepEqual(await run(), state.target);
  state.statuses.shift();
  const missing = await run();
  assert.ok(typeof missing === "string");
  assert.match(missing, /判定がありません/);
  assert.deepEqual(state.writes, []);
});

test("相互レビューは PR、レビュー、main で動くコメントの判定を区別する", () => {
  const { api, state: s } = ready();
  const pick = () => mergeTarget(api, s.event);
  s.run.path = ".github/workflows/cross-review.yml";
  assert.deepEqual(pick(), s.target);
  s.run.event = "pull_request_review";
  assert.deepEqual(pick(), s.target);
  Object.assign(s.run, { event: "issue_comment", head_branch: "main", head_sha: other, pull_requests: [] });
  assert.deepEqual(pick(), s.target);
  s.run.id++;
  assert.equal(pick(), undefined);
  s.run.id--;
  s.open.push({ ...s.source, number: 105 });
  assert.equal(pick(), undefined);
  s.open.pop();
  s.source.head.repo.id++;
  assert.equal(pick(), undefined);
  assert.deepEqual(s.writes, []);
});

test("異なる workflow、失敗、fork、対象の欠落や重複を起動の根拠にしない", () => {
  for (const change of [
    { path: ".github/workflows/untrusted.yml" }, { event: "push" }, { event: "workflow_dispatch" }, { conclusion: "failure" },
    { head_repository: { id: 5, full_name: repo } }, { head_sha: other }, { head_branch: "other" }, { pull_requests: [] },
  ]) {
    const { api, state: s } = ready();
    Object.assign(s.run, change);
    assert.equal(mergeTarget(api, s.event), undefined);
  }
  const { api, state: s } = ready();
  s.source.base.repo.id++;
  assert.equal(mergeTarget(api, s.event), undefined);
  s.source.base.repo.id--;
  s.run.pull_requests.push(s.source);
  assert.equal(mergeTarget(api, s.event), undefined);
  s.run.pull_requests.pop();
  s.source.base.ref = "release";
  assert.equal(mergeTarget(api, s.event), undefined);
});

test("ステータスの次のページを読み、名前が同じ最新の失敗で止まる", () => {
  const { state: s } = ready();
  const api: Api = (_, path) => path.endsWith("page=1") ? Array(100).fill(s.cross) : s.statuses;
  assert.equal(autoRoute(api, s.target), "auto-merge");
  s.route.description = "ずれだけ見る：README.md";
  assert.equal(autoRoute(api, s.target), "auto-merge", "新しい名前");
  s.statuses.unshift({ ...s.route, context: "REVIEW-ROUTE", state: "failure" });
  assert.equal(autoRoute(api, s.target), "stop");
});

test("判定中に API が失敗したらマージを要求しない", () => {
  const head = ready().state.target.head;
  for (const path of ["pulls/102", "graphql", "pulls/101", "git/ref/heads/main", `commits/${head}/statuses?per_page=100&page=1`,
    `pulls/102/artifacts?commit_oid=${head}`, "pulls/102/reviews?per_page=100&page=1"]) {
    const { state, attempt } = ready();
    state.fail = [path];
    if (path === "graphql" || path.startsWith("pulls/102/")) assert.match(attempt(), /確かめられない/);
    else assert.throws(attempt, /403/);
    assert.deepEqual(state.writes, [], path);
  }
});

test("マージを拒否されたとき、結果が不明なときは起動しない。再送もしない", () => {
  for (const change of [{ fail: ["pulls/102/merge"] }, { result: { merged: false } }, { result: { merged: true } }]) {
    const { state, attempt } = ready();
    Object.assign(state, change);
    assert.throws(attempt);
    assert.deepEqual(state.writes, [["PUT", "pulls/102/merge", { sha: state.target.head }]]);
  }
});

test("マージ後の作業が失敗しても残りを続け、終わらなかった workflow と Issue をすべて知らせる", () => {
  const { state, attempt } = ready();
  state.pull.body += "\nCloses #31";
  state.fail = ["actions/workflows/dashboard.yml/dispatches", "issues/30"];
  assert.throws(attempt, /：#30 を閉じる、dashboard\.yml の起動。$/);
  assert.deepEqual(state.writes.slice(1), [after[0], close(31), ...after.slice(2)]);
});

test("マージ後に閉じるのは、同じリポジトリの開いている Issue のうち Closes に書いたものだけ", () => {
  const { state, attempt } = ready();
  state.pull.body += "\nFixes #31\nRefs #32\nCloses other/repo#33\nCloses #34\nResolves #35";
  state.issues = { 34: { pull_request: { merged_at: null } }, 35: { state: "closed" } };
  assert.match(attempt(), /マージし/);
  assert.deepEqual(state.writes.slice(1), [after[0], close(30), close(31), ...after.slice(2)]);
});
