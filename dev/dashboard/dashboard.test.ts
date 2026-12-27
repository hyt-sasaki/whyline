import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readYaml, requiredSources } from "../../.github/workflows/required-checks.ts";
import { repo, type Api } from "../github/api.ts";
import { updateRoadmap } from "../roadmap/issue.ts";
import { pages, pinnedIssue } from "../roadmap/roadmap.ts";
import { dashboard, references } from "./data.ts";
import { dependencyTree, mergeOrder } from "./graph.ts";
import { html } from "./html.ts";
import { changes, previous, snapshot } from "./state.ts";
import { weeks } from "./weeks.ts";
import { generate } from "./dashboard.ts";
import { now, earlier, fixture, mapFixture } from "./fixture.ts";

const ids = (items: { number: number }[]) => items.map(i => i.number);
const current = dashboard(fixture().api, now);
const then = snapshot(dashboard(fixture(true).api, earlier));
const page = html(current, then);
const text = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

test("M1〜M6 の Issue が完了のみでも 0 件でも、管理者の判断・マージと別に集計する", () => {
  const data = dashboard(mapFixture().api, now);
  assert.deepEqual(data.board.stages.map(s => [s.number, s.total, s.closed]), [
    [1, 27, 7], [2, 2, 1], [3, 1, 1], [4, 0, 0], [5, 1, 0], [6, 1, 0],
  ]);
  assert.deepEqual(ids(data.decisions), [60, 63]);
  assert.deepEqual(ids(data.mergeable), [101, 102]);
  assert.deepEqual(ids(data.drafts), [103]);
});

test("先に入れる PR は指定の行だけから読み、重複、コメント、コード例、別のリポジトリを除く", () => {
  const body = [
    "## 判断してほしいこと", "先に #105", "<!--", "- 先に入れる PR：#106", "-->",
    "~~~md", "- 先に入れる PR：#107", "~~~", "> - 先に入れる PR：#108",
    "- 先に入れる PR：#102（準備）と #103、#102 <!-- #104 --> other/repo#110",
    "- 先に入れる PR: #111 #0 #112x #9007199254740992", "Closes #20", "<!-- 先に入れる PR：#113",
  ].join("\r\n");
  assert.deepEqual(references(body, "before"), [102, 103, 111]);
  assert.deepEqual(references(body, "closes"), [20]);
  assert.deepEqual(references("- 先に入れる PR：なし", "before"), []);
  assert.deepEqual(references(null, "before"), []);
});

test("先に入れる PR が開いている間だけ番号を出し、下書きや検査待ちをマージの件数に加えない", () => {
  const f = mapFixture();
  f.pulls[0].body += "\n- 先に入れる PR：#102、#103、#102、#101、#20、#104、#999（順に反映）";
  const requests = () => {
    const d = dashboard(f.api, now, f.project);
    const section = html(d, null).match(/<section id="requests">([^]*?)<\/section>/)![1];
    return { order: ids(d.mergeable), other: d.otherOpen, notes: text(section).match(/先に #\d+/g) ?? [] };
  };
  assert.deepEqual(requests(), { order: [102, 101], other: 1, notes: ["先に #102", "先に #103"] });
  f.evidence.get(102)!.node.statusCheckRollup.state = "PENDING";
  assert.deepEqual(requests(), { order: [101], other: 2, notes: ["先に #102", "先に #103"] });
  f.pulls[1].state = "closed";
  f.pulls[1].merged_at = "2026-12-22T02:00:00Z";
  assert.deepEqual(requests(), { order: [101], other: 1, notes: ["先に #103"] });
  f.pulls[2].state = "closed";
  assert.deepEqual(requests(), { order: [101], other: 0, notes: [] });
});

test("先に入れる PR の行がなければ取得順にかかわらず番号順にする", () => {
  const f = mapFixture();
  f.pulls.reverse();
  f.issues.reverse();
  const d = dashboard(f.api, now, f.project);
  assert.deepEqual(ids(d.mergeable), [101, 102]);
  assert.deepEqual(ids(d.decisions), [60, 63]);
});

test("分岐と合流では、先に入れる PR がそろうたびに残りから最小の番号を選ぶ", () => {
  const graph = [
    { number: 5, before: [] }, { number: 4, before: [3] }, { number: 3, before: [] },
    { number: 2, before: [3] }, { number: 1, before: [4, 2] },
  ];
  assert.deepEqual(ids(mergeOrder(graph)), [3, 2, 4, 1, 5]);
});

test("循環の前後にある PR との順番を守り、無関係な PR には番号順を使う", () => {
  const graph = [
    { number: 1, before: [2] }, { number: 2, before: [4] }, { number: 3, before: [] },
    { number: 4, before: [2, 5] }, { number: 5, before: [] },
  ];
  const ordered = mergeOrder(graph);
  assert.deepEqual(ids(ordered), [3, 5, 2, 4, 1]);
  assert.deepEqual(ids(ordered.filter(p => p.cycle)), [2, 4]);
});

test("循環している 2 本を番号順でページに残し、循環の外で待つ PR には警告を付けない", t => {
  const f = mapFixture();
  f.pulls[2].draft = false;
  f.evidence.get(103)!.node.statusCheckRollup.state = "SUCCESS";
  f.pulls[0].body += "\n- 先に入れる PR：#102";
  f.pulls[1].body += "\n- 先に入れる PR：#103";
  f.pulls[2].body += "\n- 先に入れる PR：#102";
  const dir = mkdtempSync(join(tmpdir(), "dashboard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  generate(dir, f.api, now, null, f.project);
  const section = readFileSync(join(dir, "index.html"), "utf8").match(/<section id="requests">([^]*?)<\/section>/)![1];
  const rows = [...section.matchAll(/<li class="turn-row">([^]*?)<\/li>/g)].map(m => text(m[1]));
  assert.match(rows[0], /（#102）.*先に #103.*先に入れる PR が循環している/);
  assert.match(rows[1], /（#103）.*先に #102.*先に入れる PR が循環している/);
  assert.match(rows[2], /（#101）.*先に #102/);
  assert.doesNotMatch(rows[2], /循環/);
  assert.equal(rows.length, 5);
});

test("見出し、2 レーンとマイルストーンのない Issue を表示し、PR を Issue に数えない", () => {
  // 期日の表示を確かめる例なので、GOAL の実際の期日を直しても変わらない日付で確かめる。
  const [m1, ...rest] = current.board.stages;
  const dated = { ...current, board: { ...current.board, stages: [{ ...m1, due: "2026-12-27" }, ...rest] } };
  assert.match(text(html(dated, null)), /M1 の期日まであと 5 日 、 残り 7 スライスを終えるには 1 日 1.4 件/);
  assert.deepEqual(current.lanes.map(l => [l.name, ids(l.now), ids(l.next), ids(l.waiting)]), [
    ["本機能", [101], [21, 12], [22, 23, 24, 25, 26, 27, 28, 29, 30, 33, 43]],
    ["開発者体験", [102], [50, 55], [51]], ["未設定", [], [61], []],
  ]);
  assert.match(text(page), /本機能 いま 1 PR .* 次 2 件 .* 待ち 11 件 .* 開発者体験 いま 1 PR .* 次 2 件 .* 待ち 1 件 .* マイルストーン未設定 1 件/);
  assert.match(text(page), /M1 の Issue は 27 件中 7 件が完了/);
  assert.equal(current.board.open, 4);
  assert.deepEqual(ids(current.drafts), [103]);
  assert.match(text(page), /止まっている下書き 1 件 PR #103 .*（最終更新日 2026-12-20 JST/);
  assert.match(text(html({ ...dated, now: Date.parse("2026-12-26T15:00Z") }, null)), /期日は今日/);
  assert.match(text(html({ ...dated, now: Date.parse("2026-12-27T15:00Z") }, null)), /期日を 1 日過ぎ/);
});

test("全 9 帯で閉じた子、作業中、未着手を分け、親と子、関連 PR をリンクする", () => {
  assert.deepEqual(current.slices.map(s => [s.parent.number, s.completed, s.working, s.todo]), [
    [8, 2, 0, 0], [9, 1, 1, 2], [10, 0, 0, 2], [11, 0, 0, 2], [12, 0, 0, 0],
    [13, 0, 0, 3], [14, 0, 0, 1], [15, 2, 0, 0], [16, 0, 0, 1],
  ]);
  const rows = [...page.matchAll(/<details data-slice="(.+?)">([^]*?)<\/details>/g)];
  assert.equal(rows.length, 9);
  assert.match(rows[1][2], /issues\/9"[^]*issues\/19"[^]*pull\/105"[^]*issues\/20"[^]*pull\/101"/);
  assert.match(text(rows[1][2]), /S1 #9 1 1 2/);
  assert.match(rows[4][2], /子 Issue はありません/);
});

test("公開した JSON で次の生成を比較し、初回、変化なし、新たな着手を区別する", async t => {
  const dir = mkdtempSync(join(tmpdir(), "dashboard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const read = (file: string) => readFileSync(join(dir, file), "utf8");
  const first = await previous(earlier, async () => new Response("", { status: 404 }));
  generate(dir, fixture(true).api, earlier, first);
  assert.match(read("index.html"), /前回の状態がありません/);
  assert.doesNotMatch(read("index.html"), /今回は比較していません/);
  assert.deepEqual(readdirSync(dir).sort(), ["index.html", "state.json"]);
  const before = await previous(now, async (url, init) => {
    assert.equal(url, `${pages}state.json?t=${now}`);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.headers, undefined);
    return new Response(read("state.json"));
  });
  assert.deepEqual(before, then);
  generate(dir, fixture().api, now, before);
  assert.equal(read("index.html"), page);
  assert.deepEqual(Object.values(changes(current, then)).map(ids), [[54], [108], [50]]);
  assert.match(text(page), /閉じた Issue 1 件 #54 .*マージした PR 1 件 #108 .*着手できるようになった Issue 1 件 #50/);
  const saved = JSON.parse(read("state.json"));
  assert.deepEqual(Object.keys(saved), ["version", "generatedAt", "closed", "merged", "ready"]);
  assert.deepEqual(Object.values(changes(current, saved)).map(ids), [[], [], []]);
  assert.doesNotMatch(read("state.json"), /title|body|token|login|https|owner/i);
});

test("読めない前回データや不正な番号を初回扱いにせず、状態を作り直して次回から比較する", async t => {
  const dir = mkdtempSync(join(tmpdir(), "dashboard-recovery-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const read = (file: string) => readFileSync(join(dir, file), "utf8");
  const invalid = [
    { version: 2 }, { generatedAt: "2050-01-01T00:00:00.000Z" }, { generatedAt: "不明" },
    { generatedAt: "2026-02-31T00:00:00.000Z" }, { ready: ["#8"] }, { merged: [-1] }, { closed: {} },
  ];
  for (const body of ["{", "null", "", ...invalid.map(change => JSON.stringify({ ...then, ...change }))]) {
    const broken = await previous(earlier, async () => new Response(body));
    generate(dir, fixture(true).api, earlier, broken);
    const section = read("index.html").match(/<section id="changes">([^]*?)<\/section>/);
    assert.ok(section);
    assert.equal(text(section[1]), "前回からの変化 前回の状態を読めなかったので、今回は比較していません。");
    assert.deepEqual(JSON.parse(read("state.json")), then);
    const repaired = await previous(now, async () => new Response(read("state.json")));
    generate(dir, fixture().api, now, repaired);
    assert.equal(read("index.html"), page);
    assert.deepEqual(JSON.parse(read("state.json")), snapshot(current));
  }
});

test("前回の状態の取得や応答の受信に失敗したときは生成を止める", async () => {
  for (const status of [403, 500, 503]) {
    await assert.rejects(() => previous(now, async () => new Response("", { status })), new RegExp(`HTTP ${status}`));
  }
  await assert.rejects(() => previous(now, async () => { throw new Error("通信失敗"); }), /通信失敗/);
  const interrupted = new ReadableStream({ start(controller) { controller.error(new Error("受信中断")); } });
  await assert.rejects(() => previous(now, async () => new Response(interrupted)), /受信中断/);
});

test("依存の合流・輪と出口、上位 5 件の子孫を重複なく数える", () => {
  const { tree } = current;
  assert.deepEqual(tree.bottlenecks, [21, 22, 23, 24, 27]);
  assert.equal(tree.nodes.get(21)?.descendants, 9);
  assert.deepEqual(tree.nodes.get(24)?.blockedBy, [21, 23]);
  assert.deepEqual(tree.nodes.get(23)?.blockedBy, [22]);
  assert.deepEqual(tree.path, [21, 22, 23, 24, 27, 28, 29, 30, 33, 43]);
  assert.deepEqual(tree.rows.filter(r => tree.nodes.get(r.id)!.cycle).map(r => r.id), [25, 26]);
  assert.equal(tree.nodes.get(25)?.descendants, 1);
  assert.equal(tree.rows.length, tree.nodes.size);
  assert.equal(new Set(tree.rows.map(r => r.id)).size, tree.nodes.size);
  assert.match(text(page), /ボトルネック ・ この Issue の先で待っている Issue 9 件/);
  const open = [21, 22, 23, 43].map(id => tree.nodes.get(id)!.issue);
  const line = dependencyTree(open, new Map([[22, [21]], [23, [22]], [43, [23]]]), new Set());
  assert.deepEqual(line.bottlenecks, [21]);
  const loop = dependencyTree(open, new Map([[43, [43]], [21, [22]], [22, [21]]]), new Set());
  assert.deepEqual(loop.path, []);
  assert.equal(loop.nodes.get(43)?.cycle, true);
  assert.equal(loop.nodes.get(43)?.descendants, 0);
  assert.equal(loop.rows.length, 4);
});

test("週の列と依存関係の見出し、絞り込み、印、数え方を同じ言葉で示す", () => {
  const body = text(page.slice(page.indexOf("<body>")));
  assert.doesNotMatch(body, /健康|依存の木|最長の道|子孫|種の\s*マージ率/);
  assert.match(body, /週ごとの開発状況 .*週ごとの開発状況 .*種の Issue マージ済み/);
  assert.match(body, /「種の Issue」の列は、その週に作られた種の Issue がマージまで進んだ割合です。/);
  assert.match(body, /Issue の依存関係 .*Issue の依存関係 .*出口 #43 までのいちばん長い待ちの順番/);
  assert.match(page, /value="path"><span>いちばん長い待ちの順番<\/span>/);
  assert.equal((page.match(/class="badge path">いちばん長い待ちの順番</g) ?? []).length, current.tree.path.length);
  assert.match(body, /ページの前提と数え方 .*この Issue の先で待っている Issue .*いちばん長い待ちの順番.*Issue の数.*日数/);
});

test("管理者の番には最初の段落と、現 head の cross-review が通ったマージ可能な PR だけを出す", () => {
  assert.deepEqual(ids(current.decisions), [60]);
  assert.deepEqual(ids(current.mergeable), [102]);
  assert.match(text(page), /管理者の番 2 件 判断 1・マージ 1/);
  assert.match(text(page), /週次点検に、保留中の検査も含めますか？/);
  assert.doesNotMatch(page, /次の段落は非表示/);
  for (const change of [{ mergeable_state: "blocked" }, { mergeable: null }, { state: "closed" },
    { draft: true }, { head: { sha: "f".repeat(40) } }, { base: { ref: "other" } }]) {
    const { api } = fixture();
    const result = dashboard((method, path, input) => {
      const item = api(method, path, input);
      return path === "pulls/102" ? { ...item as object, ...change } : item;
    }, now);
    assert.deepEqual(result.mergeable, []);
  }
});

test("先送りの Issue は依存先が閉じても「次」に入らず、ほかの Issue の依存先として残る", () => {
  const { api, issues } = fixture();
  issues.find(i => i.number === 50)!.labels.push({ name: "kind:deferred" });
  const data = dashboard(api, now);
  assert.deepEqual(ids(data.decisions), [60]);
  assert.deepEqual(data.weekly.map(w => w.oldest), current.weekly.map(w => w.oldest));
  assert.deepEqual(ids(data.lanes[1].next), [55]);
  assert.equal(data.tree.nodes.get(50)?.ready, false);
  assert.deepEqual(data.tree.nodes.get(51)?.blockedBy, [50]);
  assert.deepEqual(changes(data, then).ready, []);
});

test("ラベルの付け替え中は kind:decision と併存しても先送りを優先し、過去の週も判断待ちに数えない", () => {
  const { api, issues } = fixture();
  for (const id of [60, 62]) issues.find(i => i.number === id)!.labels.push({ name: "kind:deferred" });
  const data = dashboard(api, now);
  assert.deepEqual(data.decisions, []);
  assert.deepEqual(ids(data.lanes[2].next), [61]);
  assert.deepEqual(data.weekly.map(w => w.oldest), [null, null, null, null]);
  const rendered = html(data, then);
  assert.match(text(rendered), /管理者の番 1 件 判断 0・マージ 1/);
  assert.doesNotMatch(rendered, /週次点検に、保留中の検査も含めますか？/);
});

test("月曜 0 時 JST を含む 4 週の中央値・往復数・最長待ち・種の割合と欠測", () => {
  assert.deepEqual(current.weekly.map(w =>
    [w.start, w.end, w.days, w.samples, w.average, w.pulls, w.oldest?.toFixed(1), w.converted, w.seeds]), [
    ["2026-11-30", "2026-12-06", 2.5, 2, 2, 1, "4.5", 0, 0],
    ["2026-12-07", "2026-12-13", 2, 1, 0, 1, "11.5", 0, 0],
    ["2026-12-14", "2026-12-20", 2, 2, 1.5, 2, "15.5", 0, 0],
    ["2026-12-21", "2026-12-22", 1, 1, 1, 1, "17.0", 1, 2],
  ]);
  assert.match(text(page), /12\/21 〜12\/22 1\.0 1 件 1\.0 1 PR 17\.0 50% 1 \/ 2 件/);
  assert.match(text(page), /12\/07 〜12\/13 2\.0 1 件 0\.0 1 PR 11\.5 —/);
  const empty = weeks(now, [], [], () => null);
  assert.ok(empty.every(w => w.days === null && w.oldest === null && w.average === null && w.seeds === 0));
  const missing = weeks(now, current.issues, current.pulls, () => null);
  assert.ok(missing.every(w => w.average === null));
  const duplicate = { ...current.pulls.at(-1)!, targets: [19, 54] };
  assert.equal(weeks(now, current.issues, [...current.pulls, duplicate], () => 0)[3].samples, 1);
});
test("本文から自リポジトリの有効な参照だけを読み、コード例・コメント・別リポジトリを除外する", () => {
  assert.deepEqual(references(" Closes #1, Fixes #2\nResolves https://github.com/hyt-sasaki/whyline/issues/3\n" +
    "Closes hyt-sasaki/whyline#4\nFixes #1\ncloses other/repo#5\nCloses #6abc\nCloses #0\n" +
    "Closes #9999999999999999999\n<!-- Closes #7 -->\n~~~txt\nCloses #8\n~~~\n> Closes #9", "closes"), [1, 2, 3, 4]);
  assert.deepEqual(references("Not blocked by #1\n- Blocked by #2、#3\nBlocked by: #2\nblocked BY #4", "blocked"), [2, 3, 4]);
});

test("本文とタイトルをエスケープし、API から受け取った URL を HTML に展開しない", () => {
  const { issues, pulls, api } = fixture();
  const attack = `"><img src='x' onerror=alert(1)>&<script>bad()</script>`;
  Object.assign(issues.find(i => i.number === 60)!, { body: attack, title: attack, html_url: "javascript:bad()" });
  Object.assign(pulls[1], { title: attack, body: `Fixes #52\n\n${attack}`, html_url: "https://evil.example/" });
  const result = html(dashboard(api, now), then);
  assert.doesNotMatch(result, /<script|<img|javascript:|evil\.example/);
  assert.match(result, /&quot;&gt;&lt;img src=&#39;x&#39; onerror=alert\(1\)&gt;&amp;&lt;script&gt;/);
  for (const [, url] of result.matchAll(/href="([^"]+)"/g)) {
    assert.match(url, /^(?:#[a-z]+|#cap-\d+-[0-4]|https:\/\/github\.com\/hyt-sasaki\/whyline(?:\/(?:issues|pull|milestone)\/[1-9]\d*|\/blob\/main\/ledger\/goals\.cue)?)$/);
    if (url.startsWith("#")) assert.ok(result.includes(`id="${url.slice(1)}"`), url);
  }
});

test("管理者の番の段落、Issue・PR の題名と一覧の先頭はコードだけを装飾し、HTML は文字として残す", () => {
  const f = mapFixture();
  const body = html(dashboard(f.api, now, f.project), then).split("<body>")[1];
  assert.doesNotMatch(body, /\x60|\*\*|\]\(docs\)|<em>|<input>/);
  assert.match(body, /状態の <code>status<\/code> を必須にする/);
  assert.match(body, /判断：定義 の <code>status<\/code> を必須にしますか？（#63）/);
  assert.match(body, /#67 例の 項目 と <code>&lt;input&gt;<\/code> と &lt;em&gt;文字&lt;\/em&gt;/);
  assert.match(body, /class="first">#101 <code>check<\/code> で 差分 を検査する/);
  assert.match(body, /pull\/101"><code>check<\/code> で 差分 を検査する<\/a>/);
});

test("コード内の記号や識別子を残し、強調やリンクに含まれるコードもエスケープする", () => {
  const f = mapFixture();
  const decision = f.issues.find(i => i.number === 63)!;
  decision.title = "a_b_c と __重要__ な *値* と _名前_ と `**そのまま** [a](b)`";
  decision.body = "[**`<b>&`**](https://example.invalid/a_(b)) と [説明](javascript:bad())";
  const body = html(dashboard(f.api, now, f.project), null).split("<body>")[1];
  assert.match(body, /a_b_c と 重要 な 値 と 名前 と <code>\*\*そのまま\*\* \[a\]\(b\)<\/code>/);
  assert.match(body, /判断：<code>&lt;b&gt;&amp;<\/code> と 説明（#63）/);
  assert.doesNotMatch(body, /example\.invalid|javascript:bad/);
});

test("公開範囲、リポジトリ、番号、head を確認してから API を呼ぶ", () => {
  for (const field of [{ full_name: "org/fork" }, { private: true }, { visibility: "internal" }]) {
    assert.throws(() => dashboard((method, path) => {
      assert.equal(path, "");
      return { ...fixture().api(method, path) as object, ...field };
    }, now), /公開リポジトリ/);
  }
  for (const target of ["issue", "pr"]) {
    const { issues, pulls, api } = fixture();
    Object.assign(target === "issue" ? issues[0] : pulls[0], { number: "1/../private" });
    assert.throws(() => dashboard(api, now), /番号|特定できません|head/);
  }
  const { api, pulls } = fixture();
  pulls[0].head.sha = "../foreign";
  const calls: string[] = [];
  const blocked = dashboard((method, path, input) => {
    calls.push(path + JSON.stringify(input));
    return api(method, path, input);
  }, now);
  assert.doesNotMatch(calls.join("\n"), /foreign|PR_101/);
  assert.match(blocked.pulls[0].turn.label, /確かめられない.*head/);
  assert.deepEqual(ids(blocked.mergeable), [102]);
  const foreign = { number: 21, title: "非公開", repository_url: "https://api.github.com/repos/private/other" };
  const data = dashboard((method, path, input) => path.startsWith("issues/61/dependencies/") ? [foreign] : api(method, path, input), now);
  assert.equal(data.tree.nodes.get(61)?.ready, true);
  assert.doesNotMatch(html(data, null), /非公開/);
});

test("固定 Issue は同じ集計を要約して Pages にリンクし、#182 以外には書き込まない", () => {
  const { api, issues } = fixture();
  const writes: string[] = [];
  const fake: Api = (method, path, body) => {
    if (method === "GET") return api(method, path);
    if (path === "graphql") return { data: { node: { isPinned: true } } };
    writes.push(`${method} ${path}`);
    const markdown = (body as { body: string }).body;
    assert.ok(markdown.startsWith(`[ロードマップを開く](${pages})`));
    assert.ok(markdown.includes("M1 では 27 件のうち 7 件が閉じました。"));
    assert.ok(markdown.includes("| S1（#9） | 1 / 4 |"));
    assert.ok(markdown.endsWith("<!-- whyline:roadmap -->"));
    return issues.at(-1);
  };
  updateRoadmap(fake, pinnedIssue);
  issues.at(-1)!.number = 190;
  assert.throws(() => updateRoadmap(fake, pinnedIssue), /特定できません/);
  assert.deepEqual(writes, ["PATCH issues/182"]);
});

test("fork、PR の直接実行、トークンなしならネットワークに触れず理由を表示して止まる", t => {
  const cwd = mkdtempSync(join(tmpdir(), "dashboard-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: "", GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: repo, GITHUB_REF: "refs/heads/main" };
  for (const event of ["pull_request", "pull_request_target", "workflow_run", "push"]) {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "dashboard.ts")], {
      cwd, encoding: "utf8", env: { ...env, GITHUB_EVENT_NAME: event, PR_REPOSITORY: "other/fork" },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, event === "push" ? /GH_TOKEN がない/ : /fork/);
    assert.deepEqual(readdirSync(cwd), []);
  }
});

test("公開は相互レビュー後、main の check 完了後、Issue、main、2 時間ごと。権限とコードは job ごとに分離する", () => {
  const file = "dashboard.yml";
  const path = join(import.meta.dirname, "../../.github/workflows", file);
  const workflow = readYaml(path, file);
  assert.deepEqual(workflow.permissions, {});
  const triggers = workflow.on as Record<string, unknown>;
  assert.deepEqual(Object.keys(triggers).sort(), ["issues", "push", "schedule", "workflow_run"]);
  assert.deepEqual(triggers.push, { branches: ["main"] });
  assert.deepEqual(triggers.schedule, [{ cron: "17 */2 * * *" }]);
  const cross = readYaml(join(import.meta.dirname, "../../.github/workflows/cross-review.yml"), "cross-review.yml");
  const check = readYaml(join(import.meta.dirname, "../../.github/workflows/check.yml"), "check.yml");
  assert.deepEqual(triggers.workflow_run, { workflows: [cross.name, check.name], types: ["completed"] });
  for (const { source } of requiredSources().values()) assert.ok(!source.startsWith(file + "/"));
  const { source, build, deploy } = workflow.jobs as Record<string, {
    permissions?: unknown; needs?: string; if?: string; steps: { if?: string; with?: unknown; run?: string; uses?: string }[];
  }>;
  assert.equal(source.permissions, undefined);
  assert.equal(cross.name, "相互レビューの判定");
  assert.equal(check.name, "check");
  assert.deepEqual(workflow.concurrency, {
    group: "${{ github.event.workflow_run.name == 'check' && github.event.workflow_run.event != 'push' && 'roadmap-ignored-check' || 'roadmap-pages' }}",
    "cancel-in-progress": false,
  });
  const condition = source.if!.replace(/\s+/g, " ");
  const [other, review] = condition.split(` || (github.event.workflow_run.name == '${cross.name}' && `);
  assert.equal(other, `github.event_name != 'workflow_run' || (github.event.workflow_run.name == '${check.name}' && ` +
    "github.event.workflow_run.event == 'push' && github.event.workflow_run.head_branch == 'main')");
  const events = [...review.matchAll(/github\.event\.workflow_run\.event == '([a-z_]+)'/g)].map(m => m[1]);
  assert.deepEqual(events.sort(), Object.keys(cross.on as object).sort());
  const guard = source.steps[0].if!.replace(/\s+/g, " ");
  assert.match(guard, /head_repository.full_name != github.repository/);
  assert.ok(guard.includes("head_repository.id != github.event.repository.id"));
  assert.ok(guard.includes("event == 'issue_comment' && github.event.workflow_run.head_branch != 'main'"));
  assert.ok(guard.includes("(github.event.workflow_run.event != 'push' && " +
    "(github.event.workflow_run.event != 'issue_comment' || github.event.workflow_run.pull_requests[0]) && " +
    "github.event.workflow_run.pull_requests[0].head.repo.id != github.event.repository.id"));
  assert.match(source.steps[0].run!, /fork[^]*exit 1/);
  assert.equal(build.needs, "source");
  assert.deepEqual(build.permissions, { contents: "read", issues: "read", "pull-requests": "read", statuses: "read", checks: "read" });
  assert.deepEqual(build.steps[0].with, { ref: "refs/heads/main", "fetch-depth": 0, "persist-credentials": false });
  assert.deepEqual(build.steps.filter(s => s.run).map(s => s.run), ["node dev/dashboard/dashboard.ts"]);
  assert.deepEqual(build.steps.at(-1)?.with, { path: "_site" });
  assert.equal(deploy.needs, "build");
  assert.deepEqual(deploy.permissions, { pages: "write", "id-token": "write" });
  assert.equal(deploy.steps.length, 1);
  assert.match(deploy.steps[0].uses!, /^actions\/deploy-pages@[0-9a-f]{40}$/);
  assert.doesNotMatch(readFileSync(path, "utf8"), /secrets\.|download-artifact|head_sha|head_ref|continue-on-error/);
});
test("同じ週のレビューをまとめ、100 件を超えた PR だけは 2 ページ目も読む", () => {
  const { api } = fixture();
  const batches: string[][] = [];
  const pages: string[] = [];
  const data = dashboard((method, path, input) => {
    if (path.startsWith("pulls/104/reviews?")) {
      pages.push(path);
      const first = path.endsWith("page=1");
      return Array.from({ length: first ? 100 : 1 }, () => ({
        state: "COMMENTED", submitted_at: "2026-12-02T11:30:00Z", commit_id: (first ? "a" : "b").repeat(40),
      }));
    }
    const result = api(method, path, input);
    if (path === "graphql") {
      const ids = (input as { variables: { ids?: string[] } }).variables.ids;
      if (!ids) return result;
      batches.push(ids);
      if (ids.includes("PR_104")) {
        (result as { data: { nodes: { reviews: { pageInfo: { hasNextPage: boolean } } }[] } }).data.nodes[0].reviews.pageInfo.hasNextPage = true;
      }
      if (ids.includes("PR_108")) return { data: { nodes: [null] } };
    }
    return result;
  }, now);
  assert.deepEqual(batches, [["PR_104"], ["PR_105"], ["PR_106", "PR_107"], ["PR_108"]]);
  assert.deepEqual(pages, ["pulls/104/reviews?per_page=100&page=1", "pulls/104/reviews?per_page=100&page=2"]);
  assert.deepEqual(data.weekly.map(w => w.average), [2, 0, 1.5, null]);
});
