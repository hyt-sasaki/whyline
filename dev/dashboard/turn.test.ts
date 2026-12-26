import assert from "node:assert/strict";
import { test } from "node:test";
import type { Api } from "../roadmap-github.ts";
import { dashboard, references } from "./data.ts";
import { december26, decemberFixture, fixture, now } from "./fixture.ts";
import { html } from "./html.ts";
import { snapshot } from "./state.ts";

const ids = (items: { number: number }[]) => items.map(i => i.number);
const text = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

test("12/26 17:35 JST の管理者の番は判断 #194 とマージ #189。#40 は作業中、#103 は下書き", () => {
  const d = dashboard(decemberFixture().api, december26);
  assert.deepEqual(ids(d.decisions), [194]);
  assert.deepEqual(ids(d.mergeable), [189]);
  assert.deepEqual(ids(d.drafts), [103]);
  assert.deepEqual(d.lanes.map(l => ids(l.now)), [[195], [188, 189], []]);
  assert.deepEqual(d.linked(40).map(p => [p.number, p.closes, p.turn.label]), [[195, [], "現 head に verification、explainer が不足"]]);
  assert.match(d.pulls.find(p => p.number === 188)!.turn.label, /古い head/);
  assert.deepEqual([...d.active].sort((a, b) => a - b), [40, 127, 151]);
  assert.equal(d.slices[8].working, 1);
  assert.equal(d.slices[8].todo, 0);
  assert.equal(d.tree.nodes.get(40)?.ready, false);
  assert.ok(d.ready.some(i => i.number === 65));
  for (const id of [4, 5, 6, 7, 40]) assert.ok(!snapshot(d).ready.includes(id));
  const page = html(d, null);
  assert.match(text(page), /管理者の番 判断 1 件 マージ待ち 1 件/);
  const requests = page.match(/<section id="requests">([^]*?)<\/section>/)![1];
  assert.deepEqual([...requests.matchAll(/href="[^"]+\/(issues|pull)\/(\d+)"/g)].map(m => m.slice(1)), [["issues", "194"], ["pull", "189"]]);
  assert.match(text(page), /止まっている下書き 1 件 PR #103 .*最終更新日 2026-12-20 JST/);
  assert.match(text(page), /作業中 #40 .*PR #195/);
  assert.match(page, /data-issue="40"[^]*?作業中<\/span>/);
  assert.match(text(page), /マージで閉じる #151/);
  assert.doesNotMatch(text(page), /マージで閉じる #40/);
});

test("マージ待ちの条件を一つずつ外すと件数と一覧の両方から消え、外れた理由が読める", () => {
  const cases: [string, (f: ReturnType<typeof decemberFixture>) => void, RegExp][] = [
    ["下書き", f => { f.pulls[2].draft = true; }, /止まっている下書き/],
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
    ["レビューなし", f => { f.evidence.get(189)!.node.reviews.nodes = []; }, /レビュー待ち/],
    ["別 head のレビュー", f => { f.evidence.get(189)!.node.reviews.nodes[0].commit.oid = "0".repeat(40); }, /古い head/],
    ["判定が fix", f => {
      const review = f.evidence.get(189)!.node.reviews.nodes[0];
      review.body += "\n<!-- review-verdict: fix -->";
    }, /修正待ち/],
    ["変更要求", f => { f.evidence.get(189)!.node.reviews.nodes[0].state = "CHANGES_REQUESTED"; }, /修正待ち/],
    ["取り消したレビュー", f => { f.evidence.get(189)!.node.reviews.nodes[0].state = "DISMISSED"; }, /再レビュー待ち/],
    ["本文途中の merge", f => { f.evidence.get(189)!.node.reviews.nodes[0].body += "\n記入例"; }, /確かめられない.*結論/],
    ["別人の判定", f => { f.evidence.get(189)!.node.reviews.nodes[0].author.login = "other"; }, /確かめられない.*レビュー/],
    ["未解決", f => { f.evidence.get(189)!.node.reviewThreads.nodes.push({ isResolved: false }); }, /未解決/],
    ["必須の verification がない", f => { f.evidence.get(189)!.artifacts.shift(); }, /verification が不足/],
    ["必須の explainer が別 head", f => { f.evidence.get(189)!.artifacts[1].commit_oid = "f".repeat(40); }, /explainer が不足/],
  ];
  for (const [name, change, expected] of cases) {
    const f = decemberFixture();
    change(f);
    const d = dashboard(f.api, december26);
    assert.deepEqual(ids(d.mergeable), [], name);
    assert.match(d.pulls.find(p => p.number === 189)!.turn.label, expected, name);
    const page = html(d, null);
    assert.match(text(page), /管理者の番 判断 1 件 マージ待ち 0 件/, name);
    assert.doesNotMatch(page.match(/<section id="requests">([^]*?)<\/section>/)![1], /pull\/189"/, name);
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
    const d = dashboard(read, december26);
    const label = d.pulls.find(p => p.number === 189)!.turn.label;
    assert.match(label, /^確かめられない/);
    assert.match(label, reason);
    assert.equal(d.active.has(151), true);
    assert.deepEqual(ids(d.mergeable), []);
    const page = html(d, null);
    assert.ok(page.includes(label));
    assert.doesNotMatch(page + JSON.stringify(snapshot(d)), /非公開の応答|<script>/);
  }
});

test("対象の Issue の節だけを読み、閉じる語と Refs を分け、下書きと閉じた PR を作業中から外す", () => {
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
  const d = dashboard(f.api, now);
  assert.deepEqual([...d.active], [20, 23, 24, 26, 29, 30, 52]);
  assert.deepEqual(ids(d.lanes[0].waiting), [22, 25, 27, 28, 33, 43]);
  assert.ok(d.ready.some(i => i.number === 21));
  assert.match(d.drafts[0].turn.label, /2026-12-20 JST/);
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
    }, december26);
    assert.deepEqual(ids(data.mergeable), mode === "成功" ? [189] : [], mode);
    if (mode === "成功") assert.deepEqual(pages, ["c", "t", "pulls/189/files?per_page=100&page=1", "pulls/189/files?per_page=100&page=2"]);
  }
});

test("必要な資料だけを調べる。署名の前の merge、ファイルの移動、追加の検査なしの本文", () => {
  const f = decemberFixture();
  const target = f.evidence.get(189)!;
  target.node.reviews.nodes[0].body += "\r\n\r\n---\r\n_Generated by [tool](https://example.invalid/)_";
  f.pulls[2].body += "\n\n## 自動の検査のほかに確かめたこと\nなし（すべて検査済み）";
  target.artifacts = [];
  target.files = [{ filename: "docs/test.md", status: "added" }];
  let reads = 0;
  const read: Api = (m, p, b) => {
    if (p.startsWith("pulls/189/artifacts?")) reads++;
    return f.api(m, p, b);
  };
  assert.deepEqual(ids(dashboard(read, december26).mergeable), [189]);
  assert.equal(reads, 0);
  Object.assign(target.files[0], { status: "renamed", previous_filename: "dev/example.ts" });
  assert.deepEqual(ids(dashboard(read, december26).mergeable), []);
  assert.equal(reads, 1);
  target.artifacts.push({ name: "explainer", commit_oid: f.pulls[2].head.sha });
  assert.deepEqual(ids(dashboard(read, december26).mergeable), [189]);
});

test("最新のレビューだけを要求し、別の PR の成功や一部しか読めない結果を使わない", () => {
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
  }, december26);
  assert.deepEqual(ids(check({}).mergeable), [189]);
  assert.equal(queries.length, 1);
  assert.match(queries[0], /reviews\(last: 1\)/);
  for (const change of [
    { number: 195 }, { repository: { nameWithOwner: "other/repo" } }, { headRefOid: "d".repeat(40) },
    { statusCheckRollup: null }, { reviews: null }, { reviews: { nodes: [{ ...original.reviews.nodes[0], commit: null }] } },
    { reviewThreads: null }, { reviewThreads: { ...original.reviewThreads, nodes: [{ isResolved: null }] } },
  ]) {
    const data = check(change);
    assert.deepEqual(ids(data.mergeable), []);
    assert.match(data.pulls.find(p => p.number === 189)!.turn.label, /確かめられない/);
  }
});

test("GraphQL を読めないときも PR ごとに理由を出し、週の集計は平均だけを欠測にする", () => {
  const { api } = fixture();
  const data = dashboard((method, path, body) => {
    if (path === "graphql") throw new Error("HTTP 403");
    return api(method, path, body);
  }, now);
  assert.deepEqual(data.mergeable, []);
  assert.match(text(html(data, null)), /確かめられない.*検査とレビュー.*HTTP 403/);
  assert.deepEqual(data.weekly.map(w => w.average), [null, null, null, null]);
  assert.deepEqual(data.weekly.map(w => w.samples), [2, 1, 2, 1]);
});
