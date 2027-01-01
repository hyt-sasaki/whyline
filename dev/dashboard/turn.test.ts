import assert from "node:assert/strict";
import { test } from "node:test";
import { requiredSources } from "../../.github/workflows/required-checks.ts";
import type { Api } from "../github/api.ts";
import { references } from "../issue-pr/body.ts";
import { dashboard } from "./data.ts";
import { december26, decemberFixture, fixture, inspectionFixture, now } from "./fixture.ts";
import { html } from "./html.ts";
import { project } from "./progress.ts";
import { snapshot } from "./state.ts";
import { turn } from "./turn.ts";

const source = project();
const ids = (items: { number: number }[]) => items.map(i => i.number);
const text = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

const waiting = (page: string) => page.match(/<section id="requests">([^]*?)class="places"/)![1];

test("12/26 17:35 JST の管理者の対応待ちは判断 #194 とマージ #189。#40 は作業中、下書き #103 は準備中", () => {
  const d = dashboard(decemberFixture().api, december26, source);
  assert.deepEqual(ids(d.decisions), [194]);
  assert.deepEqual(ids(d.inPlace("管理者の対応待ち")), [189]);
  assert.deepEqual(ids(d.inPlace("作業中")), [103, 195]);
  assert.deepEqual(ids(d.inPlace("検査・レビュー中")), [188]);
  assert.deepEqual(d.linked(40).map(p => [p.number, p.closes, p.turn.label]), [[195, [], "現 head に explainer が不足"]]);
  assert.match(d.pulls.find(p => p.number === 188)!.turn.label, /古い head/);
  assert.deepEqual([...d.active].sort((a, b) => a - b), [40, 65, 127, 151]);
  assert.equal(d.slices[8].working, 1);
  assert.equal(d.slices[8].todo, 0);
  assert.equal(d.tree.nodes.get(40)?.ready, false);
  assert.ok(!d.ready.some(i => i.number === 65));
  for (const id of [4, 5, 6, 7, 40]) assert.ok(!snapshot(d).ready.includes(id));
  const page = html(d, null);
  assert.match(text(page), /管理者の対応待ち 2 件 マージ 1・判断 1/);
  const requests = waiting(page);
  assert.deepEqual([...requests.matchAll(/href="[^"]+\/(issues|pull)\/(\d+)"/g)].map(m => m.slice(1)), [["pull", "189"], ["issues", "194"]]);
  assert.match(text(page), /準備中（下書きを外せる、最終更新日 2026-12-20 JST）（開発者体験。#103）/);
  assert.match(text(page), /作業中 #40 .*PR #195/);
  assert.match(page, /data-issue="40"[^]*?作業中<\/span>/);
});

test("マージ待ちの条件を一つずつ外すと件数と一覧の両方から消え、外れた理由が読める", () => {
  const cases: [string, (f: ReturnType<typeof decemberFixture>) => void, RegExp][] = [
    ["下書き", f => { f.pulls[2].draft = true; }, /準備中（下書きを外せる/],
    ["base", f => { f.pulls[2].base.ref = "parent"; }, /main 以外/],
    ["競合", f => { f.api = changeDetail(f.api, { mergeable: false }); }, /競合/],
    ["検査中", f => { f.evidence.get(189)!.node.statusCheckRollup.state = "PENDING"; }, /検査/],
    ["検査失敗", f => { f.evidence.get(189)!.node.statusCheckRollup.contexts.nodes[0].conclusion = "FAILURE"; }, /検査/],
    ["cross-review 失敗", f => { f.evidence.get(189)!.node.statusCheckRollup.contexts.nodes[1].state = "FAILURE"; }, /検査/],
    ["別の検査が失敗", f => {
      f.evidence.get(189)!.node.statusCheckRollup.contexts.nodes.push({ __typename: "CheckRun", name: "other", status: "COMPLETED", conclusion: "FAILURE" });
    }, /検査/],
    ["必須の job がない", f => { f.evidence.get(189)!.node.statusCheckRollup.contexts.nodes.shift(); }, /確かめられない.*check/],
    ["同じ名前の job は status の代わりにならない", f => {
      const { nodes } = f.evidence.get(189)!.node.statusCheckRollup.contexts;
      nodes[1] = { __typename: "CheckRun", name: "cross-review", status: "COMPLETED", conclusion: "SUCCESS" };
    }, /確かめられない.*cross-review/],
    ["別 head の検査", f => { f.evidence.get(189)!.node.statusCheckRollup.commit.oid = "0".repeat(40); }, /確かめられない.*検査/],
    ["レビューなし", f => { f.evidence.get(189)!.reviews = []; }, /レビュー待ち/],
    ["別 head のレビュー", f => { f.evidence.get(189)!.reviews[0].commit_id = "0".repeat(40); }, /古い head/],
    ["判定が fix", f => {
      const review = f.evidence.get(189)!.reviews[0];
      review.body += "\n<!-- review-verdict: fix -->";
    }, /修正待ち/],
    ["変更要求", f => { f.evidence.get(189)!.reviews[0].state = "CHANGES_REQUESTED"; }, /修正待ち/],
    ["取り消したレビュー", f => { f.evidence.get(189)!.reviews[0].state = "DISMISSED"; }, /再レビュー待ち/],
    ["本文途中の merge", f => { f.evidence.get(189)!.reviews[0].body += "\n記入例"; }, /確かめられない.*結論/],
    ["別人の判定", f => { f.evidence.get(189)!.reviews[0].user.login = "other"; }, /確かめられない.*レビュー/],
    ["未解決", f => { f.evidence.get(189)!.node.reviewThreads.nodes.push({ isResolved: false }); }, /未解決/],
    ["必須の explainer がない", f => { f.evidence.get(189)!.artifacts.pop(); }, /explainer が不足/],
    ["必須の explainer が別 head", f => { f.evidence.get(189)!.artifacts[1].commit_oid = "f".repeat(40); }, /explainer が不足/],
  ];
  for (const [name, change, expected] of cases) {
    const f = decemberFixture();
    change(f);
    const d = dashboard(f.api, december26, source);
    assert.deepEqual(ids(d.inPlace("管理者の対応待ち")), [], name);
    assert.match(d.pulls.find(p => p.number === 189)!.turn.label, expected, name);
    const page = html(d, null);
    assert.match(text(page), /管理者の対応待ち 1 件 マージ 0・判断 1/, name);
    assert.doesNotMatch(waiting(page), /pull\/189"/, name);
  }
});

function changeDetail(api: Api, patch: object): Api {
  return (method, path, input) => {
    const result = api(method, path, input);
    return path === "pulls/189" ? { ...result as object, ...patch } : result;
  };
}

test("権限不足、読めない応答、取得途中の変更は該当 PR だけ理由を表示し、応答の内容を公開しない", () => {
  const { api, evidence } = decemberFixture();
  const fail = () => { throw new Error("非公開の応答 <script> (HTTP 403)"); };
  const cases: [Api, RegExp][] = [
    [(m, p, b) => p.startsWith("pulls/189/artifacts?") ? fail() : api(m, p, b), /Artifacts.*HTTP 403/],
    [(m, p, b) => p.startsWith("pulls/189/files?") ? fail() : api(m, p, b), /変更ファイル.*HTTP 403/],
    [(m, p, b) => p === "pulls/189" ? fail() : api(m, p, b), /マージ可否.*HTTP 403/],
    [(m, p, b) => p.startsWith("pulls/189/artifacts?") ? {} : api(m, p, b), /Artifacts/],
    [(m, p, b) => p === "graphql" ? { data: { node: evidence.get(189)!.node }, errors: [{ message: "非公開の応答" }] } : api(m, p, b), /検査とレビュー/],
    [changeDetail(api, { mergeable: null }), /マージ可否/],
    [changeDetail(api, { base: { ref: "main", sha: "d".repeat(40) } }), /変更/],
    [changeDetail(api, { changed_files: 101 }), /件数/],
    [changeDetail(api, { body: "編集後" }), /変更/],
    [changeDetail(api, { head: { sha: "f".repeat(40) } }), /変更/],
  ];
  for (const [read, reason] of cases) {
    const d = dashboard(read, december26, source);
    const label = d.pulls.find(p => p.number === 189)!.turn.label;
    assert.match(label, /^確かめられない/);
    assert.match(label, reason);
    assert.equal(d.active.has(151), true);
    assert.deepEqual(ids(d.inPlace("管理者の対応待ち")), []);
    const page = html(d, null);
    assert.ok(page.includes(label));
    assert.ok(ids(d.inPlace("検査・レビュー中")).includes(189));
    assert.doesNotMatch(page + JSON.stringify(snapshot(d)), /非公開の応答|<script>/);
  }
});

test("対象の Issue の節だけを読み、閉じる語と Refs を分け、下書きの対象は作業中にし、閉じた PR の対象は外す", () => {
  const body = [
    "Closes #21", "## 対象の Issue", "<!-- Refs #22 -->", "- Closes #20, Refs #23", "Refs #24（残りあり）",
    "Refs other/repo#25", "Refs https://github.com/hyt-sasaki/whyline/issues/26", "~~~", "Refs #27", "~~~",
    "> Refs #28", "### 補足", "Refs #29、#30", "## 確認", "Refs #33", "Closes #43",
  ].join("\r\n");
  assert.deepEqual(references(body, "targets"), [20, 23, 24, 26, 29, 30]);
  assert.deepEqual(references(body, "closes"), [21, 20, 43]);
  assert.deepEqual(references("Refs #40\nCloses #40", "targets"), []);
  const mixed = "## 対象の Issue\nRefs #1, Closes #2, #3、Refs #4";
  assert.deepEqual(references(mixed, "targets"), [1, 2, 3, 4]);
  assert.deepEqual(references(mixed, "closes"), [2, 3]);
  const f = fixture();
  f.pulls[0].body = body;
  f.pulls[2].body = "## 対象の Issue\nCloses #21";
  f.pulls[2].updated_at = "2026-12-19T15:00:00Z";
  f.pulls[3].body = "## 対象の Issue\nRefs #33";
  const d = dashboard(f.api, now, source);
  assert.deepEqual([...d.active], [20, 23, 24, 26, 29, 30, 52, 21]);
  assert.deepEqual(ids(d.lanes[0].waiting), [22, 25, 27, 28, 33, 43]);
  assert.ok(!d.ready.some(i => i.number === 21));
  assert.match(d.pulls[2].turn.label, /2026-12-20 JST/);
  assert.deepEqual(ids(d.linked(23)), [101]);
  assert.deepEqual(ids(d.linked(21)), [103]);
});

test("検査、スレッド、変更ファイルの次ページを取りこぼさず、取得が途中で止まれば管理者に数えない", () => {
  for (const mode of ["成功", "未解決", "欠損", "検査失敗"]) {
    const { api, evidence } = decemberFixture();
    const pages: string[] = [];
    const data = dashboard((m, p, b) => {
      const input = b as { variables: { id: string; checks: string | null; threads: string | null } };
      if (p === "graphql" && input.variables.id === "PR_189") {
        const node = structuredClone(evidence.get(189)!.node);
        const checks = node.statusCheckRollup.contexts;
        const threads = node.reviewThreads;
        if (input.variables.threads === null) {
          checks.nodes.pop();
          checks.pageInfo = { hasNextPage: true, endCursor: "c" };
          threads.pageInfo = { hasNextPage: true, endCursor: mode === "欠損" ? null : "t" };
        } else {
          pages.push(input.variables.checks!, input.variables.threads);
          checks.nodes.shift();
          if (mode === "検査失敗") checks.nodes[0].state = "FAILURE";
          threads.nodes[0].isResolved = mode !== "未解決";
        }
        return { data: { node } };
      }
      if (p.startsWith("pulls/189/files?")) {
        pages.push(p);
        if (p.endsWith("page=1")) return Array.from({ length: 100 }, (_, i) => ({ filename: `docs/${i}.md`, status: "added" }));
        return [{ filename: "dev/test.ts", status: "modified" }];
      }
      return changeDetail(api, { changed_files: 101 })(m, p, b);
    }, december26, source);
    assert.deepEqual(ids(data.inPlace("管理者の対応待ち")), mode === "成功" ? [189] : [], mode);
    if (mode === "成功") assert.deepEqual(pages, ["c", "t", "pulls/189/files?per_page=100&page=1", "pulls/189/files?per_page=100&page=2"]);
  }
});

test("必要な資料だけを調べる。署名の前の merge、ファイルの移動、「変わらない」を選んだ本文", () => {
  const f = decemberFixture();
  const target = f.evidence.get(189)!;
  target.reviews[0].body += "\r\n\r\n---\r\n_Generated by [tool](https://example.invalid/)_";
  f.pulls[2].body += "\n\n## 外から見える振る舞いが変わるか\n- [x] 変わらない";
  target.artifacts = [];
  target.files = [{ filename: "docs/test.md", status: "added" }];
  let reads = 0;
  const read: Api = (m, p, b) => {
    if (p.startsWith("pulls/189/artifacts?")) reads++;
    return f.api(m, p, b);
  };
  assert.deepEqual(ids(dashboard(read, december26, source).inPlace("管理者の対応待ち")), [189]);
  assert.equal(reads, 0);
  Object.assign(target.files[0], { status: "renamed", previous_filename: "dev/example.ts" });
  assert.deepEqual(ids(dashboard(read, december26, source).inPlace("管理者の対応待ち")), []);
  assert.equal(reads, 1);
  target.artifacts.push({ name: "explainer", commit_oid: f.pulls[2].head.sha });
  assert.deepEqual(ids(dashboard(read, december26, source).inPlace("管理者の対応待ち")), [189]);
});

test("下書きは作業中のまま、下書きでないときと同じ理由を「準備中」に出し、管理者の対応待ちには入れない", () => {
  const cases: [string, (f: ReturnType<typeof decemberFixture>) => void, string, RegExp][] = [
    ["検査待ち", f => { f.evidence.get(189)!.node.statusCheckRollup.state = "PENDING"; }, "checks", /検査の成功待ち/],
    ["レビュー待ち", f => { f.evidence.get(189)!.reviews = []; }, "review", /レビュー待ち/],
    ["修正待ち", f => { f.evidence.get(189)!.reviews[0].state = "CHANGES_REQUESTED"; }, "author", /修正待ち/],
    ["資料の不足", f => { f.evidence.get(189)!.artifacts.pop(); }, "author", /explainer が不足/],
    ["競合", f => { f.api = changeDetail(f.api, { mergeable: false, mergeable_state: "dirty" }); }, "author", /競合の解消待ち/],
    ["競合が不明", f => { f.api = changeDetail(f.api, { mergeable: null }); }, "unknown", /確かめられない（マージ可否が不明）/],
    ["途中で下書きを外した", f => { f.api = changeDetail(f.api, { draft: false }); }, "unknown", /取得中に PR が変更された/],
    ["条件がそろった", () => {}, "draft", /下書きを外せる/],
    ["条件がそろっても blocked", f => { f.api = changeDetail(f.api, { mergeable_state: "blocked" }); }, "draft", /下書きを外せる/],
  ];
  for (const [name, change, kind, reason] of cases) {
    const f = decemberFixture();
    f.pulls[2].draft = true;
    change(f);
    const d = dashboard(f.api, december26, source);
    const { turn } = d.pulls.find(p => p.number === 189)!;
    assert.equal(turn.kind, kind, name);
    assert.match(turn.label, reason, name);
    assert.match(turn.label, /^準備中（.+、最終更新日 2026-12-20 JST）$/, name);
    assert.equal(d.active.has(151), true, name);
    assert.ok(!d.ready.some(i => i.number === 151), name);
    assert.ok(!ids(d.inPlace("ほかの作業待ち")).includes(189), name);
    assert.deepEqual(ids(d.inPlace("管理者の対応待ち")), [], name);
    const page = text(html(d, null));
    assert.ok(page.includes(turn.label), name);
    assert.match(page, /管理者の対応待ち 1 件 マージ 0・判断 1/, name);
    assert.doesNotMatch(page, /止まっている下書き/, name);
  }
});

test("別の PR の成功や一部しか読めない検査、コミット、スレッドを使わない", () => {
  const { api, evidence } = decemberFixture();
  const original = evidence.get(189)!.node;
  const queries: string[] = [];
  const check = (change: object) => dashboard((method, path, body) => {
    if (path === "graphql") {
      const { query, variables } = body as { query: string; variables: { id: string } };
      if (variables.id === "PR_189") {
        queries.push(query);
        return { data: { node: { ...original, ...change } } };
      }
    }
    return api(method, path, body);
  }, december26, source);
  assert.deepEqual(ids(check({}).inPlace("管理者の対応待ち")), [189]);
  assert.equal(queries.length, 1);
  assert.doesNotMatch(queries[0], /reviews\(last: 1\)/);
  for (const change of [
    { number: 195 }, { repository: { nameWithOwner: "other/repo" } }, { headRefOid: "d".repeat(40) },
    { statusCheckRollup: null }, { commits: null }, { commits: { totalCount: 2 } },
    { reviewThreads: null }, { reviewThreads: { ...original.reviewThreads, nodes: [{ isResolved: null }] } },
  ]) {
    const data = check(change);
    assert.deepEqual(ids(data.inPlace("管理者の対応待ち")), []);
    assert.match(data.pulls.find(p => p.number === 189)!.turn.label, /確かめられない/);
  }
});

test("GraphQL を読めないときも PR ごとに理由を出し、週の集計は平均だけを欠測にする", () => {
  const { api } = fixture();
  const data = dashboard((method, path, body) => {
    if (path === "graphql") throw new Error("HTTP 403");
    return api(method, path, body);
  }, now, source);
  assert.deepEqual(data.inPlace("管理者の対応待ち"), []);
  assert.match(text(html(data, null)), /確かめられない.*検査とレビュー.*HTTP 403/);
  assert.deepEqual(data.weekly.map(w => w.average), [null, null, null, null]);
  assert.deepEqual(data.weekly.map(w => w.samples), [2, 1, 2, 1]);
});

const required = requiredSources();
type Example = ReturnType<typeof decemberFixture>;
function classify(f: Example, number: number, api = f.api) {
  return turn(api, f.pulls.find(p => p.number === number)!, required);
}

test("Stacked PR は比較先が一つ下のブランチでも、main に入る PR の検査とレビューが済めば位置を表示する", () => {
  const f = decemberFixture();
  const pr = f.pulls[2];
  pr.base.ref = "previous";
  pr.stack = { id: 10, base: { ref: "main" }, position: 2, size: 3 };
  const d = dashboard(f.api, december26, source);
  assert.deepEqual(ids(d.inPlace("管理者の対応待ち")), [189]);
  const page = html(d, null);
  assert.match(waiting(page), /pull\/189"/);
  assert.match(text(page), /マージ（Stacked PR の 2\/3。一番上からまとめてマージ）/);

  const facts = f.evidence.get(189)!;
  facts.node.statusCheckRollup.state = "PENDING";
  assert.equal(classify(f, 189).kind, "checks");
  facts.node.statusCheckRollup.state = "SUCCESS";
  facts.reviews = [];
  assert.equal(classify(f, 189).kind, "review");
});

test("Stacked PR の行き先が main 以外なら作成者の番、位置が不正ならマージ待ちにしない", () => {
  const f = decemberFixture();
  const pr = f.pulls[2];
  pr.stack = { id: 10, base: { ref: "release" }, position: 1, size: 3 };
  assert.equal(classify(f, 189).kind, "author");
  pr.stack.base.ref = "main";
  assert.match(classify(f, 189).label, /Stacked PR の 1\/3/);
  for (const position of [0, 1.5, 4]) {
    pr.stack.position = position;
    assert.equal(classify(f, 189).kind, "unknown");
  }
});

test("Stacked PR の比較先、行き先、位置が取得中に変わればマージ待ちにしない", () => {
  const f = decemberFixture();
  const pr = f.pulls[2];
  pr.base.ref = "previous";
  const stack = { id: 10, base: { ref: "main" }, position: 2, size: 3 };
  pr.stack = stack;
  for (const change of [
    { base: { ...pr.base, ref: "another" } }, { base: { ...pr.base, sha: "d".repeat(40) } },
    { stack: { ...stack, base: { ref: "release" } } }, { stack: { ...stack, position: 3 } },
    { stack: { ...stack, size: 4 } }, { stack: null },
  ]) {
    assert.match(classify(f, 189, changeDetail(f.api, change)).label, /取得中に PR が変更された/);
  }
});

test("検査の担当だけが書いた #216・#220 は指摘なしの要約でマージ待ちになる。返信は数えない", () => {
  const f = inspectionFixture();
  const api: Api = (m, p, b) => {
    assert.doesNotMatch(p, /\/reviews\?/);
    return f.api(m, p, b);
  };
  const data = dashboard(api, december26, source);
  assert.deepEqual(ids(data.inPlace("管理者の対応待ち")), [216, 220]);
  assert.match(text(html(data, null)), /管理者の対応待ち 2 件 マージ 2・判断 0/);
  const e = f.evidence.get(216)!;
  e.reviews.push({ ...f.evidence.get(220)!.reviews[0], commit_id: f.pulls[0].head.sha });
  assert.equal(classify(f, 216).kind, "manager");
  e.node.reviewThreads.nodes.push({ isResolved: false });
  assert.match(classify(f, 216).label, /未解決のスレッド/);
  e.node.reviewThreads.nodes.pop();
  e.artifacts.pop();
  assert.match(classify(f, 216).label, /explainer が不足/);
});

test("最新の自動レビューの要約だけを読み、未完了、古い head、未解決、読み取り不能を分ける", () => {
  const f = inspectionFixture();
  const e = f.evidence.get(216)!;
  const summary = e.comments[0];
  const ok = { status: "completed", commit_sha: f.pulls[0].head.sha, has_unresolved_findings: false };
  const mark = (code_review: unknown) => `<!-- codex-review-state:v1 ${JSON.stringify({ code_review })} -->`;
  for (const [body, kind, label] of [
    [mark({ ...ok, status: "in_progress" }), "review", /レビュー待ち/],
    [mark({ ...ok, commit_sha: "f".repeat(40) }), "review", /古い head/],
    [mark({ ...ok, has_unresolved_findings: true }), "author", /修正待ち/],
    [mark({ ...ok, has_unresolved_findings: "false" }), "unknown", /確かめられない/],
    [mark({ ...ok, commit_sha: null }), "unknown", /確かめられない/],
    [mark({ ...ok, status: null }), "unknown", /確かめられない/],
    [mark(null), "unknown", /確かめられない/],
    ["<!-- codex-review-state:v1 {broken} -->", "unknown", /確かめられない/],
    ["<!-- codex-review-state:v2 {} -->", "unknown", /確かめられない/],
    [mark(ok) + "\n" + mark({ ...ok, has_unresolved_findings: true }), "unknown", /確かめられない/],
    ["要約\r\n" + mark(ok) + "\r\n", "manager", /マージ待ち/],
    ["ほかのコメント", "manager", /マージ待ち/],
  ] as const) {
    e.comments = [summary, { ...summary, body }, { ...summary, user: { login: "other" } }];
    const actual = classify(f, 216);
    assert.equal(actual.kind, kind, body);
    assert.match(actual.label, label);
    assert.doesNotMatch(actual.label, /broken/);
  }
  e.comments = [{ ...summary, user: { login: "other" } }];
  assert.equal(classify(f, 216).kind, "unknown");
});

test("マージは作者の判定から除外し、混在時は検査の担当の最新のレビューを使う", () => {
  const f = decemberFixture();
  const e = f.evidence.get(189)!;
  const inspected = e.reviews[0];
  const other = inspectionFixture().evidence.get(216)!.commits[0];
  e.commits.unshift(other);
  e.node.commits.totalCount++;
  e.reviews.push({ ...inspected, body: "" }, { ...inspected, body: "別のコメント" });
  assert.equal(classify(f, 189).kind, "manager");
  e.reviews.push({ ...inspected, body: inspected.body.replace("merge", "fix") }, { ...inspected, body: "" });
  assert.equal(classify(f, 189).kind, "author");
  e.reviews.push({ ...inspected, commit_id: "b".repeat(40) });
  assert.equal(classify(f, 189).kind, "review");
  e.reviews.push(inspected);
  assert.equal(classify(f, 189).kind, "manager");
  const bot = inspectionFixture();
  const entry = bot.evidence.get(216)!;
  entry.commits.unshift({ ...e.commits[1], parents: [{}, {}] });
  entry.node.commits.totalCount++;
  assert.equal(classify(bot, 216).kind, "manager");
  entry.commits[0].parents.pop();
  assert.notEqual(classify(bot, 216).kind, "manager");
  entry.commits[0].commit.author.email = "";
  assert.equal(classify(bot, 216).kind, "unknown");
});

test("ひも付けのない任意資料があっても、必要資料は現 head のものだけを認める", () => {
  const f = decemberFixture();
  const e = f.evidence.get(189)!;
  e.artifacts.push({ name: "optional", commit_oid: null });
  assert.equal(classify(f, 189).kind, "manager");
  const explainer = e.artifacts.find(a => a.name === "explainer")!;
  explainer.commit_oid = null;
  assert.match(classify(f, 189).label, /explainer が不足/);
  explainer.commit_oid = "invalid";
  assert.equal(classify(f, 189).kind, "unknown");
});

test("コミット、要約、レビューは 2 ページ目の判定も読み、途中の HTTP 403 では古い成功を使わない", () => {
  const f = inspectionFixture();
  const e = f.evidence.get(216)!;
  const normal = decemberFixture();
  const review = normal.evidence.get(189)!.reviews[0];
  const comment = e.comments[0];
  const commits = Array.from({ length: 100 }, (_, i) => ({ ...e.commits[0], sha: (i + 1).toString(16).padStart(40, "0") }));
  function pages(fixture: Example, path: string, first: unknown[], last?: unknown[]): Api {
    return (m, p, b) => {
      if (p === `${path}?per_page=100&page=1`) return first;
      if (p === `${path}?per_page=100&page=2`) {
        if (!last) throw new Error("公開しない文言 (HTTP 403)");
        return last;
      }
      return fixture.api(m, p, b);
    };
  }
  const comments = Array(100).fill(comment);
  const reviews = Array(100).fill(review);
  const fix = { ...review, body: review.body.replace("merge", "fix") };
  const unresolved = { ...comment, body: comment.body.replace("false", "true") };
  assert.equal(classify(f, 216, pages(f, "issues/216/comments", comments, [unresolved])).kind, "author");
  assert.equal(classify(normal, 189, pages(normal, "pulls/189/reviews", reviews, [fix])).kind, "author");
  assert.equal(classify(normal, 189, pages(normal, "pulls/189/reviews", reviews, [{ ...review, body: null }])).kind, "manager");
  e.node.commits.totalCount = 101;
  const last = e.commits.at(-1)!;
  assert.equal(classify(f, 216, pages(f, "pulls/216/commits", commits, [last])).kind, "manager");
  const mixed = { ...last, commit: { author: { email: "other@example.invalid" } } };
  assert.equal(classify(f, 216, pages(f, "pulls/216/commits", commits, [mixed])).kind, "review");
  assert.equal(classify(f, 216, pages(f, "pulls/216/commits", commits, [])).kind, "unknown");
  for (const [fixture, number, path, entries, reason] of [
    [f, 216, "pulls/216/commits", commits, /コミット一覧/],
    [inspectionFixture(), 216, "issues/216/comments", comments, /自動レビューの要約/],
    [normal, 189, "pulls/189/reviews", reviews, /検査の担当のレビュー/],
  ] as const) {
    const actual = classify(fixture, number, pages(fixture, path, entries));
    assert.equal(actual.kind, "unknown");
    assert.match(actual.label, reason);
    assert.match(actual.label, /確かめられない.*HTTP 403/);
    assert.doesNotMatch(actual.label, /公開しない文言/);
  }
});

test("最新のレビューやコミットが不明なら、それより古い成功には戻らない", () => {
  const f = decemberFixture();
  const e = f.evidence.get(189)!;
  const review = e.reviews[0];
  for (const change of [{ commit_id: null }, { user: null }, { state: null }, { body: undefined }]) {
    const api: Api = (m, p, b) => p.startsWith("pulls/189/reviews?")
      ? [review, { ...review, ...change }] : f.api(m, p, b);
    assert.equal(classify(f, 189, api).kind, "unknown");
  }
  const duplicate = e.commits[0];
  e.node.commits.totalCount = 2;
  e.commits.push(duplicate);
  assert.equal(classify(f, 189).kind, "unknown");
  e.commits[1] = { ...duplicate, sha: "f".repeat(40) };
  e.commits[0].parents = [{}, {}];
  e.commits[1].parents = [{}, {}];
  assert.equal(classify(f, 189).kind, "unknown");
});
