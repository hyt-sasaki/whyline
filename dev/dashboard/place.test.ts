import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboard } from "./data.ts";
import { december26, december30Fixture } from "./fixture.ts";
import { html } from "./html.ts";
import { project } from "./progress.ts";

const source = project();
const places = ["管理者の対応待ち", "検査・レビュー中", "作業中", "ほかの作業待ち"] as const;
type Example = ReturnType<typeof december30Fixture>;
type Row = { place: string; reason: string; related: number[] };

function read(f: Example) {
  const d = dashboard(f.api, december26, source);
  const rows = new Map<number, Row>();
  for (const place of places) for (const p of d.inPlace(place)) {
    assert.ok(!rows.has(p.number), `#${p.number} が 2 か所にあります`);
    rows.set(p.number, { place, reason: p.reason, related: p.related.map(r => r.number) });
  }
  const open = f.pulls.filter(p => p.state === "open").map(p => p.number);
  assert.deepEqual([...rows.keys()].sort((a, b) => a - b), open);
  const page = html(d, null).split("<body>")[1];
  const requests = page.match(/<section id="requests">([^]*?)<\/section>/)![1];
  for (const number of open) {
    const row = new RegExp(`<li[^>]*>(?:(?!</li>)[^])*pull/${number}"`, "g");
    assert.equal(requests.match(row)?.length, 1, `#${number} の行`);
  }
  return { rows, requests };
}
const pull = (f: Example, number: number) => f.pulls.find(p => p.number === number)!;
const contexts = (f: Example, number: number) => f.evidence.get(number)!.node.statusCheckRollup.contexts.nodes;
const answer = (f: Example, number: number, merge: string) => {
  const pr = pull(f, number);
  pr.body = pr.body!.replace(/マージしてよいか：.*/, `マージしてよいか：${merge}`);
};
function stack(f: Example, numbers: number[]) {
  numbers.forEach((number, i) => {
    pull(f, number).stack = { id: 10, base: { ref: "main" }, position: i + 1, size: numbers.length };
    if (i) pull(f, number).body += `\n- 先に入れる PR：#${numbers[i - 1]}`;
  });
}

test("2026-12-30 16 時ごろの 8 本は、管理者が動ける #545 と #547 だけを対応待ちにする", () => {
  const { rows } = read(december30Fixture());
  const numbers = (place: string) => [...rows].filter(([, row]) => row.place === place).map(([n]) => n);
  assert.deepEqual(places.map(numbers), [[545, 547], [], [463, 465, 486, 491, 494], [484]]);
  assert.deepEqual(rows.get(484), { place: "ほかの作業待ち", reason: "先に入れる PR", related: [463, 465] });
});

test("分け方の条件を、上から順に最初に当てはまった 1 つだけ使う", () => {
  const wait = (f: Example) => { f.evidence.get(545)!.node.statusCheckRollup.state = "PENDING"; };
  const fail = (name: string) => (f: Example) => {
    wait(f);
    contexts(f, 545).push({ __typename: "StatusContext", context: name, state: "FAILURE" });
  };
  const before = (f: Example, number: number) => { pull(f, 545).body += `\n- 先に入れる PR：#${number}`; };
  const close = (f: Example, number: number, merged_at: string | null) => Object.assign(pull(f, number), { state: "closed", merged_at });
  const draft = (f: Example) => { pull(f, 545).draft = true; };
  const cases: [string, (f: Example) => void, string, string, number[]?][] = [
    ["1 下書き", draft, "作業中", "準備中（下書きを外せる、最終更新日 2026-12-20 JST）"],
    ["2 修正待ち", f => { f.evidence.get(545)!.reviews[0].state = "CHANGES_REQUESTED"; }, "作業中", "修正待ち"],
    ["3 検査の失敗", fail("check"), "作業中", "検査 `check` が失敗"],
    ["3 は先に入れる PR より先", f => { fail("check")(f); before(f, 463); }, "作業中", "検査 `check` が失敗"],
    ["3 下書きの検査の失敗", f => { draft(f); fail("check")(f); }, "作業中", "準備中（検査 `check` が失敗、最終更新日 2026-12-20 JST）"],
    ["4 検査待ち", wait, "検査・レビュー中", "検査の成功待ち"],
    ["4 レビューがまだない", fail("cross-review"), "検査・レビュー中", "レビュー待ち"],
    ["4 省略と中立は失敗に数えない", f => {
      contexts(f, 545).push({ __typename: "CheckRun", name: "skip", status: "COMPLETED", conclusion: "SKIPPED" },
        { __typename: "CheckRun", name: "neutral", status: "COMPLETED", conclusion: "NEUTRAL" });
      wait(f);
    }, "検査・レビュー中", "検査の成功待ち"],
    ["4 状態が不明", f => { contexts(f, 545).shift(); }, "検査・レビュー中", "確かめられない（必須の検査 check の結果がない）"],
    ["5 先に入れる PR がマージされずに閉じた", f => { before(f, 486); before(f, 463); close(f, 486, null); }, "作業中", "本文の直し待ち"],
    ["6 先に入れる PR が開いている", f => { before(f, 463); answer(f, 545, "まだ"); }, "ほかの作業待ち", "先に入れる PR", [463]],
    ["7 まだ", f => answer(f, 545, "まだ。作り直したほうがよい"), "作業中", "本文の「マージしてよいか」が「まだ」"],
    ["7 未記入", f => answer(f, 545, ""), "作業中", "本文の「マージしてよいか」が「未記入」"],
    ["7 下書きの「まだ」", f => { draft(f); answer(f, 545, "まだ"); }, "作業中", "本文の「マージしてよいか」が「まだ」"],
    ["8 同じ Stack の PR がまだ", f => { stack(f, [545, 547]); answer(f, 547, "まだ"); }, "ほかの作業待ち", "一緒にマージする PR", [547]],
    ["9 先に入れる PR がマージ済み", f => { before(f, 486); close(f, 486, "2026-12-30T00:00:00Z"); }, "管理者の対応待ち", "マージ"],
  ];
  for (const [name, change, place, reason, related = []] of cases) {
    const f = december30Fixture();
    change(f);
    assert.deepEqual(read(f).rows.get(545), { place, reason, related }, name);
  }
});

test("Stacked PR は全部の準備が済んだときだけ、まとめて対応待ちにする", () => {
  const placeOf = (change: (f: Example) => void) => {
    const f = december30Fixture();
    stack(f, [545, 547]);
    change(f);
    const { rows } = read(f);
    return [545, 547].map(n => rows.get(n)!.place);
  };
  assert.deepEqual(placeOf(() => {}), ["管理者の対応待ち", "管理者の対応待ち"]);
  assert.deepEqual(placeOf(f => answer(f, 547, "まだ")), ["ほかの作業待ち", "作業中"]);
  assert.deepEqual(placeOf(f => answer(f, 545, "まだ")), ["作業中", "ほかの作業待ち"]);
  assert.deepEqual(placeOf(f => { pull(f, 547).draft = true; }), ["ほかの作業待ち", "作業中"]);
  assert.deepEqual(placeOf(f => { pull(f, 545).draft = true; pull(f, 547).draft = true; }), ["作業中", "作業中"]);
});

test("待っている理由にある PR は、必ず題名と一緒に出す", () => {
  const f = december30Fixture();
  stack(f, [545, 547]);
  answer(f, 547, "まだ");
  const { requests } = read(f);
  for (const number of [463, 465, 547]) assert.ok(requests.includes(`「${pull(f, number).title}」（#${number}）`), `#${number}`);
});
