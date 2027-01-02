import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { repo } from "../../modules/github/api.ts";
import { references } from "../../modules/issue-pr/public.ts";
import { dashboard } from "./data.ts";
import { dependencyTree, mergeOrder } from "./graph.ts";
import { html } from "./html.ts";
import { project } from "./progress.ts";
import { weeks } from "./weeks.ts";
import { generate } from "./dashboard.ts";
import { now, fixture, mapFixture } from "./fixture.ts";

const source = { ...project(), goalStatus: mapFixture().project.goalStatus };
const ids = (items: { number: number }[]) => items.map(i => i.number);
const current = dashboard(fixture().api, now, source);
const page = html(current);
const text = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

test("M1〜M6 の Issue が完了のみでも 0 件でも、管理者の判断・マージと別に集計する", () => {
  const data = dashboard(mapFixture().api, now, source);
  assert.deepEqual(data.board.stages.map(s => [s.number, s.total, s.closed]), [
    [1, 27, 7], [8, 0, 0], [2, 2, 1], [3, 1, 1], [4, 0, 0], [5, 1, 0], [6, 1, 0],
  ]);
  assert.deepEqual(ids(data.decisions), [60, 63]);
  assert.deepEqual(ids(data.inPlace("管理者の対応待ち")), [101, 102]);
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

test("先に入れる PR が開いている間だけ「ほかの作業待ち」に入れ、題名と番号を出す", () => {
  const f = mapFixture();
  f.pulls[0].body += "\n- 先に入れる PR：#102、#103、#102、#101、#20、#104、#999（順に反映）";
  const waiting = () => {
    const d = dashboard(f.api, now, f.project);
    return [ids(d.inPlace("管理者の対応待ち")), d.inPlace("ほかの作業待ち").map(p => [p.number, p.reason, ids(p.related)])];
  };
  assert.deepEqual(waiting(), [[102], [[101, "先に入れる PR", [102, 103]]]]);
  assert.match(text(html(dashboard(f.api, now, f.project))),
    /ほかの作業待ち 1 本 check で 差分 を検査する（#101） check で 差分 を検査する 先に入れる PR：「レビュー資料を見直す」（#102）、「開発の手順をそろえる」（#103）（M1。#101）/);
  Object.assign(f.pulls[1], { state: "closed", merged_at: "2026-12-22T02:00:00Z" });
  assert.deepEqual(waiting(), [[], [[101, "先に入れる PR", [103]]]]);
  Object.assign(f.pulls[2], { state: "closed", merged_at: "2026-12-22T02:00:00Z" });
  assert.deepEqual(waiting(), [[101], []]);
});

test("先に入れる PR の行がなければ取得順にかかわらず番号順にする", () => {
  const f = mapFixture();
  f.pulls.reverse();
  f.issues.reverse();
  const d = dashboard(f.api, now, f.project);
  assert.deepEqual(ids(d.inPlace("管理者の対応待ち")), [101, 102]);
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
  generate(dir, f.api, now, f.project);
  const section = readFileSync(join(dir, "index.html"), "utf8").match(/<section id="requests">([^]*?)<\/section>/)![1];
  const rows = [...section.split('class="places"')[1].matchAll(/<li class="turn-row">([^]*?)<\/li>/g)].map(m => text(m[1]));
  assert.match(rows[0], /先に入れる PR：.*（#103）.*#102）.*先に入れる PR が循環している/);
  assert.match(rows[1], /先に入れる PR：.*（#102）.*#103）.*先に入れる PR が循環している/);
  assert.match(rows[2], /先に入れる PR：.*（#102）.*#101）/);
  assert.doesNotMatch(rows[2], /循環/);
  assert.equal(rows.length, 3);
});

test("見出し、2 レーンとマイルストーンのない Issue を表示し、PR を Issue に数えない", () => {
  // 期日の表示を確かめる例なので、GOAL の実際の期日を直しても変わらない日付で確かめる。
  const [m1, ...rest] = current.board.stages;
  const dated = { ...current, board: { ...current.board, stages: [{ ...m1, due: "2026-12-27" }, ...rest] } };
  assert.match(text(html(dated)), /M1 の期日まであと 5 日 、 残り 7 スライスを終えるには 1 日 1.4 件/);
  assert.deepEqual(current.lanes.map(l => [l.name, ids(l.next), ids(l.waiting)]), [
    ["本機能", [21, 12], [22, 23, 24, 25, 26, 27, 28, 29, 30, 33, 43]],
    ["開発者体験", [50, 55], [51]], ["未設定", [61], []],
  ]);
  assert.match(text(page), /本機能 次 2 件 .* 待ち 11 件 .* 開発者体験 次 2 件 .* 待ち 1 件 .* マイルストーン未設定 1 件/);
  assert.match(text(page), /M1 の Issue は 27 件中 7 件が完了/);
  assert.equal(current.board.open, 4);
  assert.match(text(page), /検査・レビュー中 2 本 .*開発の手順をそろえる 準備中（検査の成功待ち、最終更新日 2026-12-20 JST）（開発者体験。#103）/);
  assert.doesNotMatch(page, /止まっている下書き/);
  assert.match(text(html({ ...dated, now: Date.parse("2026-12-26T15:00Z") })), /期日は今日/);
  assert.match(text(html({ ...dated, now: Date.parse("2026-12-27T15:00Z") })), /期日を 1 日過ぎ/);
});

test("終わった目的は、期日の前でもあとでも「完了」だけを出し、ほかの目的の期日を消さない", () => {
  const [m1, m15, ...rest] = current.board.stages;
  const done = <S extends typeof m1>(s: S) => ({ ...s, goal: { ...s.goal, status: "done" } });
  const show = (stages: typeof current.board.stages, at: string) => {
    const out = html({ ...current, now: Date.parse(at), board: { ...current.board, stages } });
    const row = (code: string) => text(out.split(`data-stage="${code}">`)[1].split("</summary>")[0].split("</article>")[0]);
    return { out, row };
  };
  const dated = { ...m1, due: "2026-12-27" };
  for (const at of ["2026-12-22T03:00Z", "2026-12-26T15:00Z", "2026-12-30T03:00Z"]) {
    const { out, row } = show([done(dated), m15, ...rest], at);
    assert.match(row("M1"), /^M1 定義ファイルと検査 完了 \d+ \/ \d+ REQ Issue 残り/);
    assert.match(text(out), /M1 のスライス M1 は完了しました。 M1 の Issue は/);
    assert.doesNotMatch(out.slice(out.indexOf("<body>")), /class="rm-now"|赤い縦線|M1 の期日|超過/);
    assert.match(text(out), /M1.5〜M6 の期日は未定です。/);
  }
  const { out, row } = show([dated, done(m15), ...rest], "2026-12-22T03:00Z");
  assert.match(row("M1.5"), /^M1.5 ほかのリポジトリで使う 完了 /);
  assert.match(row("M1"), /期日 12\/27（あと 5 日）/);
  assert.match(text(out), /M2〜M6 の期日は未定です。/);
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

test("24 時間の変化は GitHub の時刻だけで決め、23 時間前は数え、25 時間前は数えない", () => {
  const changed = (f: ReturnType<typeof fixture>) => Object.values(dashboard(f.api, now, source).changes).map(ids);
  const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  const f = fixture();
  const issue = (number: number) => f.issues.find(i => i.number === number)!;
  const merged = f.pulls.find(p => p.number === 108)!;
  // #50 は本文の Blocked by #54、#55 は作られた時刻で「始められるようになった」になる。
  assert.deepEqual(changed(f), [[54], [108], [50, 55]]);
  issue(54).closed_at = merged.merged_at = issue(55).created_at = hoursAgo(23);
  assert.deepEqual(changed(f), [[54], [108], [50, 55]]);
  issue(54).closed_at = merged.merged_at = issue(55).created_at = hoursAgo(25);
  assert.deepEqual(changed(f), [[], [], []]);
  issue(54).closed_at = merged.merged_at = issue(55).created_at = hoursAgo(-1);
  assert.deepEqual(changed(f), [[], [], []]);
  // #21 の待ち先は GitHub の依存だけにある。まだ待つ相手がある #24 は、#17 が閉じても始められない。
  f.deps[21] = [17];
  f.deps[24].push(17);
  issue(17).closed_at = hoursAgo(23);
  assert.deepEqual(changed(f), [[17], [], [21]]);
});

test("待っていた Issue がすべて閉じていても依存を読み、相手が 1 件もないときだけ省く", () => {
  const f = fixture();
  const closed = f.issues.find(i => i.number === 17)!;
  f.deps[21] = [17];
  closed.closed_at = new Date(now - 3_600_000).toISOString();
  const read = (total_blocked_by: number) => {
    Object.assign(f.issues.find(i => i.number === 21)!, { issue_dependencies_summary: { blocked_by: 0, total_blocked_by } });
    let calls = 0;
    const d = dashboard((method, path, input) => {
      if (path.startsWith("issues/21/dependencies/")) calls++;
      return f.api(method, path, input);
    }, now, source);
    return [calls, ids(d.changes.ready).includes(21)];
  };
  assert.deepEqual(read(1), [1, true]);
  assert.deepEqual(read(0), [0, false]);
});

test("24 時間の変化は閉じたままでも 3 つの件数を出し、開くと題名と番号が読める", t => {
  const dir = mkdtempSync(join(tmpdir(), "dashboard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  generate(dir, fixture().api, now, source);
  assert.deepEqual(readdirSync(dir), ["index.html"]);
  assert.equal(readFileSync(join(dir, "index.html"), "utf8"), page);
  const [, summary, body] = page.match(/<summary><b>24 時間の変化<\/b>([^]*?)<\/summary><section id="changes">([^]*?)<\/section>/)!;
  assert.equal(text(summary), "閉じた Issue 1 件・マージした PR 1 本・始められるようになった Issue 2 件");
  assert.match(text(body), /^24 時間の変化 2026-12-21 12:00 JST から集計まで 閉じた Issue 1 件 [^#]*（#54） .*マージした PR 1 本 [^#]*（#108） .*始められるようになった Issue 2 件 [^#]*（#50）/);
  assert.match(text(page), /ラベルを外しただけで始められるようになった Issue.*数えません。/);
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
  assert.doesNotMatch(body, /健康|依存の木|最長の道|子孫|種の/);
  assert.match(body, /週ごとの開発状況 .*週ごとの開発状況 .*判断待ち 最長（日）/);
  assert.match(body, /Issue の依存関係 .*Issue の依存関係 .*出口 #43 までのいちばん長い待ちの順番/);
  assert.match(page, /value="path"><span>いちばん長い待ちの順番<\/span>/);
  assert.equal((page.match(/class="badge path">いちばん長い待ちの順番</g) ?? []).length, current.tree.path.length);
  assert.match(body, /ページの前提と数え方 .*この Issue の先で待っている Issue .*いちばん長い待ちの順番.*Issue の数.*日数/);
});

test("管理者の対応待ちには最初の段落と、現 head の cross-review が通ったマージ可能な PR だけを出す", () => {
  assert.deepEqual(ids(current.decisions), [60]);
  assert.deepEqual(ids(current.inPlace("管理者の対応待ち")), [102]);
  assert.match(text(page), /管理者の対応待ち 2 件 マージ 1・判断 1/);
  assert.match(text(page), /週次点検に、保留中の検査も含めますか？/);
  assert.doesNotMatch(page, /次の段落は非表示/);
  for (const change of [{ mergeable_state: "blocked" }, { mergeable: null }, { state: "closed" },
    { draft: true }, { head: { sha: "f".repeat(40) } }, { base: { ref: "other" } }]) {
    const { api } = fixture();
    const result = dashboard((method, path, input) => {
      const item = api(method, path, input);
      return path === "pulls/102" ? { ...item as object, ...change } : item;
    }, now, source);
    assert.deepEqual(result.inPlace("管理者の対応待ち"), []);
  }
});

test("「次」は、ほかのマイルストーンの優先の印がある Issue より、進行中のマイルストーンの印のない Issue を先に並べる", () => {
  const { api, issues } = fixture();
  const stage = (status: string) => current.board.stages.find(s => s.goal.status === status)!.number;
  for (const [id, number, labels] of [[12, stage("planned"), [{ name: "priority:high" }]], [21, stage("active"), []]] as const) {
    const issue = issues.find(i => i.number === id)!;
    issue.milestone!.number = number;
    issue.labels = [...labels];
  }
  assert.deepEqual(ids(dashboard(api, now, source).lanes[0].next), [21, 12]);
});

test("先送りの Issue は依存先が閉じても「次」に入らず、ほかの Issue の依存先として残る", () => {
  const { api, issues } = fixture();
  issues.find(i => i.number === 50)!.labels.push({ name: "kind:deferred" });
  const data = dashboard(api, now, source);
  assert.deepEqual(ids(data.decisions), [60]);
  assert.deepEqual(data.weekly.map(w => w.oldest), current.weekly.map(w => w.oldest));
  assert.deepEqual(ids(data.lanes[1].next), [55]);
  assert.equal(data.tree.nodes.get(50)?.ready, false);
  assert.deepEqual(data.tree.nodes.get(51)?.blockedBy, [50]);
  assert.deepEqual(ids(data.changes.ready), [55]);
});

test("ラベルの付け替え中は kind:decision と併存しても先送りを優先し、過去の週も判断待ちに数えない", () => {
  const { api, issues } = fixture();
  for (const id of [60, 62]) issues.find(i => i.number === id)!.labels.push({ name: "kind:deferred" });
  const data = dashboard(api, now, source);
  assert.deepEqual(data.decisions, []);
  assert.deepEqual(ids(data.lanes[2].next), [61]);
  assert.deepEqual(data.weekly.map(w => w.oldest), [null, null, null, null]);
  const rendered = html(data);
  assert.match(text(rendered), /管理者の対応待ち 1 件 マージ 1・判断 0/);
  assert.doesNotMatch(rendered, /週次点検に、保留中の検査も含めますか？/);
});

test("月曜 0 時 JST を含む 4 週の中央値・往復数・最長待ちと欠測", () => {
  assert.deepEqual(current.weekly.map(w =>
    [w.start, w.end, w.days, w.samples, w.average, w.pulls, w.oldest?.toFixed(1)]), [
    ["2026-11-30", "2026-12-06", 2.5, 2, 2, 1, "4.5"],
    ["2026-12-07", "2026-12-13", 2, 1, 0, 1, "11.5"],
    ["2026-12-14", "2026-12-20", 2, 2, 1.5, 2, "15.5"],
    ["2026-12-21", "2026-12-22", 1, 1, 1, 1, "17.0"],
  ]);
  assert.match(text(page), /12\/21 〜12\/22 1\.0 1 件 1\.0 1 PR 17\.0/);
  assert.match(text(page), /12\/07 〜12\/13 2\.0 1 件 0\.0 1 PR 11\.5/);
  const empty = weeks(now, [], [], () => null);
  assert.ok(empty.every(w => w.days === null && w.oldest === null && w.average === null));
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
  const result = html(dashboard(api, now, source));
  assert.doesNotMatch(result, /<script|<img|javascript:|evil\.example/);
  assert.match(result, /&quot;&gt;&lt;img src=&#39;x&#39; onerror=alert\(1\)&gt;&amp;&lt;script&gt;/);
  for (const [, url] of result.matchAll(/href="([^"]+)"/g)) {
    assert.match(url, /^(?:#[a-z]+|#cap-\d+-[0-4]|https:\/\/github\.com\/hyt-sasaki\/whyline(?:\/(?:issues|pull|milestone)\/[1-9]\d*|\/blob\/main\/ledger\/goals\.cue)?)$/);
    if (url.startsWith("#")) assert.ok(result.includes(`id="${url.slice(1)}"`), url);
  }
});

test("管理者の対応待ちの段落、Issue・PR の題名と一覧の先頭はコードだけを装飾し、HTML は文字として残す", () => {
  const f = mapFixture();
  const body = html(dashboard(f.api, now, f.project)).split("<body>")[1];
  assert.doesNotMatch(body, /\x60|\*\*|\]\(docs\)|<em>|<input>/);
  assert.match(body, /状態の <code>status<\/code> を必須にする/);
  assert.match(body, /判断：定義 の <code>status<\/code> を必須にしますか？（#63）/);
  assert.match(body, /#67 例の 項目 と <code>&lt;input&gt;<\/code> と &lt;em&gt;文字&lt;\/em&gt;/);
  assert.match(body, /class="first">開発の手順をそろえる（#103）/);
  assert.match(body, /pull\/101"><code>check<\/code> で 差分 を検査する<\/a>/);
});

test("コード内の記号や識別子を残し、強調やリンクに含まれるコードもエスケープする", () => {
  const f = mapFixture();
  const decision = f.issues.find(i => i.number === 63)!;
  decision.title = "a_b_c と __重要__ な *値* と _名前_ と `**そのまま** [a](b)`";
  decision.body = "[**`<b>&`**](https://example.invalid/a_(b)) と [説明](javascript:bad())";
  const body = html(dashboard(f.api, now, f.project)).split("<body>")[1];
  assert.match(body, /a_b_c と 重要 な 値 と 名前 と <code>\*\*そのまま\*\* \[a\]\(b\)<\/code>/);
  assert.match(body, /判断：<code>&lt;b&gt;&amp;<\/code> と 説明（#63）/);
  assert.doesNotMatch(body, /example\.invalid|javascript:bad/);
});

test("公開範囲、リポジトリ、番号、head を確認してから API を呼ぶ", () => {
  for (const field of [{ full_name: "org/fork" }, { private: true }, { visibility: "internal" }]) {
    assert.throws(() => dashboard((method, path) => {
      assert.equal(path, "");
      return { ...fixture().api(method, path) as object, ...field };
    }, now, source), /公開リポジトリ/);
  }
  for (const target of ["issue", "pr"]) {
    const { issues, pulls, api } = fixture();
    Object.assign(target === "issue" ? issues[0] : pulls[0], { number: "1/../private" });
    assert.throws(() => dashboard(api, now, source), /番号|特定できません|head/);
  }
  const { api, pulls } = fixture();
  pulls[0].head.sha = "../foreign";
  const calls: string[] = [];
  const blocked = dashboard((method, path, input) => {
    calls.push(path + JSON.stringify(input));
    return api(method, path, input);
  }, now, source);
  assert.doesNotMatch(calls.join("\n"), /foreign|PR_101/);
  assert.match(blocked.pulls[0].turn.label, /確かめられない.*head/);
  assert.deepEqual(ids(blocked.inPlace("管理者の対応待ち")), [102]);
  const foreign = { number: 21, title: "非公開", repository_url: "https://api.github.com/repos/private/other" };
  const data = dashboard((method, path, input) => path.startsWith("issues/61/dependencies/") ? [foreign] : api(method, path, input), now, source);
  assert.equal(data.tree.nodes.get(61)?.ready, true);
  assert.doesNotMatch(html(data), /非公開/);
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
  }, now, source);
  assert.deepEqual(batches, [["PR_104"], ["PR_105"], ["PR_106", "PR_107"], ["PR_108"]]);
  assert.deepEqual(pages, ["pulls/104/reviews?per_page=100&page=1", "pulls/104/reviews?per_page=100&page=2"]);
  assert.deepEqual(data.weekly.map(w => w.average), [2, 0, 1.5, null]);
});
