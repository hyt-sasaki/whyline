import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboard } from "./data.ts";
import { mapFixture, now } from "./fixture.ts";
import { html } from "./html.ts";
import { mainCheck, requirements } from "./progress.ts";

const text = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

test("状態、管理者の番、6 つの目的、くわしく、前提の順に並べ、4 件目から畳む", () => {
  const f = mapFixture();
  const page = html(dashboard(f.api, now, f.project), null);
  assert.match(page, /content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"/);
  assert.doesNotMatch(page, /<script|<details[^>]*\sopen\b|できること地図/);
  const body = page.slice(page.indexOf("<body>"));
  assert.match(body, /class="top-strip"[^]*id="requests"[^]*id="roadmap"[^]*id="deep"[^]*id="premises"/);
  assert.match(text(body), /M1 進行中 動く：init \/ check \/ query \/ test main check 成功 11:18/);
  const section = body.match(/<section id="requests">([^]*?)<\/section>/)![1];
  assert.match(text(section), /^管理者の番 4 件 判断 2・マージ 2 ほかの開いている PR 1 本/);
  const [shown, rest] = section.split('<details class="more">');
  const links = (s: string) => [...s.matchAll(/href="[^"]+\/(issues|pull)\/(\d+)"/g)].map(m => m.slice(1));
  assert.deepEqual(links(shown), [["issues", "60"], ["issues", "63"], ["pull", "101"]]);
  assert.match(text(shown), /マージ：M1。#20 が閉じる（#101）/);
  assert.match(text(rest), /^ほか 1 件/);
  assert.deepEqual(links(rest), [["pull", "102"]]);
  assert.deepEqual([...body.matchAll(/<details class="deep"[^>]*><summary><b>([^<]+)/g)].map(m => m[1]),
    ["健康", "動いているもの", "依存の木", "前回からの変化"]);
  assert.match(body, /id="weeks"[^]*class="lanes"[^]*id="slices"[^]*id="tree"[^]*id="changes"[^]*ページの前提と数え方/);
});

test("M1〜M6 の進みは REQ、一覧は Issue を数え、期日と今日の線は M1 にだけ置く", () => {
  const f = mapFixture();
  const d = dashboard(f.api, now, f.project);
  const page = html(d, null);
  const rows = [...page.matchAll(/data-stage="(M\d)">([^]*?)<\/article>/g)];
  assert.equal(rows.length, 6);
  assert.match(text(page), /全ゴール（88 REQ） 確かめ済み \/ 全 REQ。.*M2〜M6 に期日はなく.*after の順だけ/);
  const expected = [
    ["M1", 19, 39, 20, 7, 0], ["M2", 0, 16, 1, 1, 38], ["M3", 0, 11, 0, 1, 54],
    ["M4", 0, 11, 0, 0, 38], ["M5", 0, 3, 1, 0, 66], ["M6", 0, 8, 1, 0, 38],
  ] as const;
  for (const [index, [number, tested, total, open, closed, start]] of expected.entries()) {
    const [, code, row] = rows[index];
    assert.equal(code, number);
    assert.ok(row.includes(`>${tested} / ${total} REQ<`), code);
    assert.ok(row.includes(`style="left:${start}%;width:`), code);
    assert.ok(row.includes(`class="rm-fill" style="width:${tested / total * 100}%"`), code);
    assert.ok(row.includes(open + closed ? `Issue 残り ${open}` : "Issue なし"), code);
    assert.equal(row.includes('<summary class="rm-top">'), open + closed > 0);
    const [first, rest = ""] = row.split('<details class="closed">');
    assert.equal((first.match(/\/issues\/\d+"/g) ?? []).length, open, code);
    assert.equal((rest.match(/\/issues\/\d+"/g) ?? []).length, closed, code);
    assert.equal(rest.length > 0, closed > 0);
    if (index === 0) {
      assert.match(row, /class="rm-now" title="今日 2026-12-22".*[^]*期日 12\/27（あと 5 日）/);
    } else {
      assert.doesNotMatch(row, /期日|今日|rm-due|rm-now|\d\d\/\d\d/);
    }
  }
  const extra = { ...f.issues.find(i => i.number === 67)!, number: 69, milestone: { number: 1, due_on: null } };
  f.issues.push(extra);
  const changed = html(dashboard(f.api, now, f.project), null);
  assert.match(text(changed), /19 \/ 39 REQ Issue 残り 21/);
  assert.deepEqual(changed.match(/class="rm-fill"[^>]+/g), page.match(/class="rm-fill"[^>]+/g));
  d.board.stages[0].due = "未定";
  assert.doesNotMatch(html(d, null), /class="rm-now"|class="rm-due"|M1 の縦線は今日/);
});

test("REQ は検査ファイルが複数あっても 1 件、実装待ち・手動確認・ファイルなしは分母だけ", () => {
  const req = { kind: "Req", goal: "M1", verify: "test" } as const;
  const items = {
    a: req, b: { ...req, verify: "rule" }, c: req, d: { ...req, verify: "manual" }, e: req, other: { kind: "Goal" },
  } as const;
  const result = requirements({ items, waiting: { c: true } }, new Set(["a", "a", "b", "c", "d", "other"]));
  assert.deepEqual(result.map(r => r.tested), [true, true, false, false, false]);
});

test("main の check は生成対象のコミットに一致する結果だけを表示し、未確認や失敗を成功にしない", () => {
  const f = mapFixture();
  const head = f.project.head;
  const run = {
    head_sha: head, app: { slug: "github-actions" }, name: "check", status: "completed", conclusion: "success",
    started_at: "2026-12-22T02:10:00Z", completed_at: "2026-12-22T02:18:00Z",
  };
  const check = (patch: object) => mainCheck(() => ({ total_count: 1, check_runs: [{ ...run, ...patch }] }), head);
  assert.deepEqual(check({}), { status: "成功", at: Date.parse(run.completed_at) });
  assert.deepEqual(check({ status: "in_progress" }), { status: "実行中", at: Date.parse(run.started_at) });
  for (const patch of [{ head_sha: "a".repeat(40) }, { name: "other" }, { app: { slug: "other" } },
    { conclusion: "cancelled" }, { status: "queued" }]) assert.equal(check(patch).status, "結果待ち");
  assert.equal(check({ conclusion: "failure" }).status, "失敗");
  assert.equal(check({ completed_at: "不正" }).status, "取得不可");
  for (const check_runs of [[run], [run, run]]) {
    assert.equal(mainCheck(() => ({ total_count: 2, check_runs }), head).status, "取得不可");
  }
  const data = dashboard((method, path, input) => {
    if (path.startsWith("commits/")) throw new Error("HTTP 403 公開しない応答");
    return f.api(method, path, input);
  }, now, f.project);
  const page = html(data, null);
  assert.doesNotMatch(page, /公開しない応答|main check 成功/);
  assert.match(text(page), /main check 取得不可.*テスト・規則あり（合否未確認）/);
  assert.deepEqual(data.mergeable.map(p => p.number), [101, 102]);
});
