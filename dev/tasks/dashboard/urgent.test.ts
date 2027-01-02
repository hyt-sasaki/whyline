import assert from "node:assert/strict";
import { test } from "node:test";
import { hour, issue, pull, responses } from "../../modules/github/sample.ts";
import { dashboard } from "./data.ts";
import { mapFixture, now } from "./fixture.ts";
import { html } from "./html.ts";

const { project } = mapFixture();
// ページは M1 のスライスの親を必ず読む。閉じておき、並びには出さない。
const parents = Array.from({ length: 9 }, (_, i) => issue(i + 8, "スライスの親", 1, "", [], hour("12-01"), hour("12-02")));
const development = 7;
const merged = hour("12-20");
type Work = Parameters<typeof responses>;

const ids = (items: { number: number }[]) => items.map(i => i.number);
function read(issues: Work[0], pulls: Work[1], deps: Record<number, number[]> = {}) {
  const reviews = Object.fromEntries(pulls.filter(p => p.merged_at).map(p => [p.number, [p.number]]));
  const d = dashboard(responses([...parents, ...issues], pulls, {}, deps, reviews).api, now, project);
  const all = (kind: "next" | "waiting") => ids(d.lanes.flatMap(lane => lane[kind])).sort((a, b) => a - b);
  const page = html(d);
  // PR のリンクを含む行の文。番号のリンクは #番号 として残る。
  const shown = page.match(/<section id="requests">([^]*?)class="places"/)![1];
  const queue = [...shown.matchAll(/<li class="turn-row">[^]*?pull\/(\d+)"[^]*?<\/li>/g)].map(m => Number(m[1]));
  const row = (number: number) => page.match(new RegExp(`<li class="turn-row">(?:(?!</li>)[^])*?pull/${number}"[^]*?</li>`))![0].replace(/<[^>]*>/g, "");
  return { queue, next: all("next"), waiting: all("waiting"), started: ids(d.changes.ready), page, row };
}
const stacked = (number: number, body: string, position: number) =>
  Object.assign(pull(number, `積んだ PR ${position}`, body), { stack: { id: 9, base: { ref: "main" }, position, size: 2 } });

test("マージ待ちの PR は、番号が大きくても、対象の Issue が進行中の目的、ほかの目的、開発者体験の順に並ぶ", () => {
  const { queue } = read(
    [issue(30, "開発者体験", development), issue(31, "ほかの目的", 2), issue(32, "進行中の目的", 1), issue(33, "未設定", 0)],
    [pull(101, "a", "Closes #30"), pull(102, "b", "Closes #31"), pull(103, "c", "Closes #32"), pull(104, "d", "Closes #33"),
      pull(105, "対象が 2 件なら急ぐほうで比べる", "Refs #30 #32")]);
  assert.deepEqual(queue, [103, 105, 102, 101, 104]);
});

test("同じ段の PR は、優先の印、待っている作業の多さ、番号の小ささの順に並ぶ", () => {
  const { queue, row } = read(
    [issue(30, "印も待ちもない", 2), issue(31, "印も待ちもない", 2), issue(32, "1 件が待つ", 2), issue(33, "2 件が待つ", 2),
      issue(34, "優先", 2, "", ["priority:high"]),
      issue(40, "PR を待つ", 2, "Blocked by #103"), issue(41, "Issue を待つ", 2), issue(42, "PR を待つ", 2, "Blocked by #104")],
    [pull(101, "a", "Closes #30"), pull(102, "b", "Closes #31"), pull(103, "c", "Closes #32"), pull(104, "d", "Closes #33"), pull(105, "e", "Closes #34")],
    { 41: [33] });
  assert.deepEqual(queue, [105, 104, 103, 101, 102]);
  assert.match(row(104), /#33 が閉じる。#41、#42 が待っている/);
  assert.match(row(103), /#32 が閉じる。#40 が待っている/);
  assert.doesNotMatch(row(101), /待っている/);
});

test("上の PR だけを待つ作業があると、下の PR も一緒に上がり、Stack の中の順番と待ちの数は変わらない", () => {
  const { queue, row } = read(
    [issue(30, "単独", 2), issue(31, "下", 2), issue(32, "上の PR の Issue が下の PR を待つ", 2, "Blocked by #102"), issue(40, "上の PR を待つ", 2, "Blocked by #103")],
    [pull(101, "a", "Closes #30"), stacked(102, "Closes #31", 1), stacked(103, "Closes #32\n\n- 先に入れる PR：#102", 2)]);
  assert.deepEqual(queue, [102, 103, 101]);
  assert.match(row(102), /。#40 が待っている/);
});

test("同じ作業の Issue と PR は 1 件と数え、閉じた Issue、マージ済みの PR、先の先の待ちは数えない", () => {
  const { queue, row } = read(
    [issue(30, "4 つが待つように見える", 2), issue(31, "2 件が待つ", 2),
      issue(40, "待つ Issue", 2, "Blocked by #101"), issue(41, "閉じた Issue", 2, "Blocked by #101", [], hour("12-01"), merged),
      issue(42, "先の先で待つ", 2, "Blocked by #40"), issue(43, "待つ", 2, "Blocked by #102"), issue(44, "待つ", 2, "Blocked by #102")],
    [pull(101, "a", "Closes #30"), pull(102, "b", "Closes #31"),
      pull(103, "待つ Issue の PR", "Closes #40\n\n- 先に入れる PR：#101"), pull(104, "マージ済み", "Refs #30\n\n- 先に入れる PR：#101", merged)]);
  assert.deepEqual(queue, [102, 101]);
  assert.match(row(101), /。#40 が待っている/);
});

test("同じ Issue の続きが PR を待つときは「続きが待っている」と出し、ほかの Issue と並ぶときも番号を分ける", () => {
  const one = [issue(30, "2 本に分けた作業", 2, "Blocked by #101")];
  const pulls = [pull(101, "1 本目", "Refs #30")];
  assert.match(read(one, pulls).row(101), /。#30 の続きが待っている/);
  assert.match(read([...one, issue(31, "別の作業", 2, "Blocked by #101")], pulls).row(101), /。#30 の続き、#31 が待っている/);
});

test("開いている PR を待つ Issue は「待ち」と依存関係に出て、PR がマージされると「次」に戻る", () => {
  const issues = [issue(30, "先の作業", 2), issue(40, "PR を待つ", 2, "Blocked by #101")];
  const before = read(issues, [pull(101, "a", "Refs #30")]);
  assert.deepEqual([before.next, before.waiting], [[], [40]]);
  assert.match(before.page.replace(/<[^>]*>/g, ""), /#101 のマージ待ち/);
  const after = read(issues, [pull(101, "a", "Refs #30", merged)]);
  assert.deepEqual([after.next, after.waiting], [[30, 40], []]);
  assert.doesNotMatch(after.page, /のマージ待ち/);
});

test("PR だけを待っていた Issue は、PR が 24 時間以内にマージされたときだけ「始められるようになった」に出る", () => {
  const issues = [issue(30, "先の作業", 2), issue(40, "PR を待つ", 2, "Blocked by #101")];
  const started = (hours: number) => read(issues, [pull(101, "a", "Refs #30", new Date(now - hours * 3_600_000).toISOString())]).started;
  assert.deepEqual([started(23), started(25)], [[40], []]);
});
