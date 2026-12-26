import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readPrevious, recordWeekly, type WeeklyRun } from "./audit-weekly.ts";
import { viewId } from "./review-viewpoints.ts";
import { repo, type Api } from "./roadmap-github.ts";
import { weeklyViewpoints } from "./weekly-viewpoints.ts";

const commit = "a".repeat(40);
const [owner] = repo.split("/");
const prefix = ".apm/skills/design-viewpoints/viewpoints/";
const file = (id: string) => ({ path: prefix + id + ".example.md", mode: "100644" });
const files = [file("VIEW-8q3d"), file("VIEW-e6xz")];
const merged = (number: number) => ({ number, merged_at: new Date(number * 1000).toISOString() });
const inside = "- 要修正: 依存を整理する。\n  観点: VIEW-8q3d";
const outside = "- 要修正: 説明図を載せる。\n  観点: なし\n  防ぎ方: 観点を足す";
const kind = "\n  種類: 手順の抜け";
const review = (id: number, known = "なし", other = "なし") => ({
  id, user: { login: owner }, state: "COMMENTED",
  body: `検査の担当のレビュー（再確認）\n## 観点ごと\n${known}\n## 観点の外\n${other}`,
});
const neutral = (count: number) => Array.from({ length: count }, (_, i) => review(100 + i));

function fixture(reviews: unknown[], tree = files): Api {
  return (method, path) => {
    assert.equal(method, "GET");
    if (path === `git/trees/${commit}?recursive=1`) return { tree, truncated: false };
    if (path === "pulls?state=closed&base=main&sort=created&direction=asc&per_page=100&page=1") return [merged(1)];
    if (path === "pulls/1/reviews?per_page=100&page=1") return reviews;
    throw new Error(path);
  };
}

test("同じ種類の観点なしは 2 件から、指摘 0 件の観点は集計 20 件から候補に挙げる", () => {
  const data = [review(1, inside, outside + kind), review(2, "なし", outside + kind), ...neutral(17),
    review(1), review(3, "- 要修正: 欄がない")];
  const before = weeklyViewpoints(commit, fixture(data));
  assert.match(before, /レビュー 19 件を集計/);
  assert.match(before, /欄の抜け 1 件（#1）/);
  assert.match(before, /あと 1 件/);
  assert.match(before, /足す・直す候補/);
  assert.doesNotMatch(before, /消す・まとめる候補|VIEW-e6xz/);
  const report = weeklyViewpoints(commit, fixture([...data, review(4)]));
  assert.match(report, /レビュー 20 件を集計/);
  assert.doesNotMatch(report, /あと \d+ 件/);
  assert.equal(report.match(/足す・直す候補/g)?.length, 1);
  assert.match(report, /手順の抜け.*2 件（#1）/);
  assert.equal(report.match(/消す・まとめる候補/g)?.length, 1);
  assert.match(report, /消す・まとめる候補　VIEW-e6xz は指摘 0 件/);
  assert.doesNotMatch(report, /VIEW-8q3d|検査に上げる候補|まとめ直す候補/);
  assert.match(report, /1 件の Issue/);
  assert.match(weeklyViewpoints(commit, fixture([...data, review(4), review(5)])), /消す・まとめる候補　VIEW-e6xz/);
});

test("#115、#125、#129 の旧書式は PR 番号付きで数え、書き直したレビューだけを集計する", () => {
  const old = new Map([
    [115, "：直してほしい点が 1 件あります\n## 直してほしいこと（1 件）\n1. explainer が載っていない。"],
    [125, "（再確認）\n直してほしい点はありません。\n## 観点ごとの確認\n結合\n## 次の Issue の候補"],
    [129, "：直してほしい点が 1 件あります\n## 直してほしいこと（1 件）\n1. 資料の説明が消えた。"],
  ]);
  const report = weeklyViewpoints(commit, (method, path) => {
    assert.equal(method, "GET");
    if (path.startsWith("git/trees/")) return { tree: files, truncated: false };
    if (path.startsWith("pulls?")) return [...old.keys()].map(merged);
    const number = Number(path.split("/")[1]);
    const revised = number === 125 ? review(number, "結合に問題はありません。", "次の Issue の候補です。")
      : review(number, "なし", outside + kind);
    return [{ ...review(number + 1000), body: "検査の担当のレビュー" + old.get(number) }, revised];
  });
  assert.match(report, /レビュー 3 件を集計/);
  assert.match(report, /欄の抜け 3 件（#115、#125、#129）/);
  assert.match(report, /あと 17 件/);
  assert.match(report, /手順の抜け.*2 件/);
  assert.doesNotMatch(report, /消す・まとめる候補/);
});

test("スキルの記入例と実在する観点の ID を使い、欄の抜けは各レビューで 1 回だけ数える", () => {
  const root = join(import.meta.dirname, "..");
  const tree = readdirSync(join(root, prefix), { withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => ({ path: prefix + entry.name, mode: "100644" }));
  const ids = tree.map(entry => viewId(entry.path, entry.mode));
  assert.ok(ids.includes("VIEW-8q3d") && ids.includes("VIEW-e6xz"));
  for (const path of ["VIEW-1234.md", "VIEW-1234..md", "VIEW-iiii.test.md", "other/VIEW-1234.test.md"]) {
    assert.equal(viewId(prefix + path, "100644"), undefined);
  }
  const guide = readFileSync(join(root, prefix, "../SKILL.md"), "utf8");
  const sample = /```md\r?\n(検査の担当のレビュー[^]*?)\r?\n```/.exec(guide)?.[1];
  assert.ok(sample);
  assert.ok(sample.endsWith("<!-- review-verdict: fix -->"));
  const valid = { ...review(1), body: sample };
  const incomplete = [
    sample.replace("## 観点ごと", "## 確認したこと"), sample.replace("## 観点の外", ""),
    sample.replace("観点: VIEW-e6xz", ""), sample.replace("VIEW-e6xz", "VIEW-zzzz"),
    sample.replace("防ぎ方: 観点を足す", ""), sample.replace("観点を足す", "  "),
    sample.replace("観点: VIEW-e6xz", "観点: なし").replace("防ぎ方: 観点を足す", ""),
  ].map((body, index) => ({ ...review(index + 2), body }));
  const report = weeklyViewpoints(commit, fixture([valid, ...incomplete, incomplete[0]], tree));
  assert.match(report, /レビュー 1 件を集計/);
  assert.match(report, /欄の抜け 7 件（#1）/);
  assert.doesNotMatch(report, /足す・直す候補/);
});

test("種類がないときは補わず、種類が別なら合算しない。機械化は全件が明示されたときだけ", () => {
  const check = inside + "\n  防ぎ方: 検査にする（#151）";
  const data = [review(1, check, outside + kind), review(2, check, outside + "\n  種類: その他\n" + outside)];
  const report = weeklyViewpoints(commit, fixture(data));
  assert.match(report, /種類の記載がない 1 件/);
  assert.doesNotMatch(report, /足す・直す候補/);
  assert.match(report, /検査に上げる候補　VIEW-8q3d の 2 件/);
  assert.doesNotMatch(weeklyViewpoints(commit, fixture([...data, review(3, inside)])), /検査に上げる候補/);
  const none = weeklyViewpoints(commit, fixture([review(1, inside + "\n" + inside.replace("8q3d", "e6xz"))]));
  assert.match(none, /候補はありません/);
});

test("8 個ではまとめ直さず、9 個で提案する。別の場所・リンク・同じ ID は数えない", () => {
  const eight = Array.from({ length: 8 }, (_, i) => file("VIEW-000" + i));
  const extra = [{ ...file("VIEW-1234"), mode: "120000" }, { path: "VIEW-1234.other.md", mode: "100644" }, eight[0]];
  const report = weeklyViewpoints(commit, fixture(neutral(20), [...eight, ...extra]));
  assert.equal(report.match(/消す・まとめる候補/g)?.length, 8);
  assert.doesNotMatch(report, /まとめ直す候補/);
  assert.match(weeklyViewpoints(commit, fixture([review(1)], [...eight, file("VIEW-0008")])), /まとめ直す候補.*9 個/);
});

test("投稿者・先頭行・提出状態が違うものは集計せず、旧形式だけなら 0 件と決めつけない", () => {
  const sample = review(1, inside, outside + kind);
  const report = weeklyViewpoints(commit, fixture([
    { ...sample, user: { login: "another" } }, { ...sample, body: "\n" + sample.body },
    { ...sample, state: "DISMISSED" }, { ...sample, state: "PENDING" }, { ...sample, user: null },
    { ...sample, body: "検査の担当のレビュー\n## 直してほしいこと" },
    review(2, "- 要修正: 欄がない"), review(3, inside.replace("VIEW-8q3d", "VIEW-zzzz")),
  ]));
  assert.match(report, /レビュー 0 件を集計/);
  assert.match(report, /欄の抜け 3 件（#1）/);
  assert.match(report, /あと 20 件/);
  assert.match(report, /候補を出せません/);
  assert.doesNotMatch(report, /消す・まとめる候補|足す・直す候補/);
});

test("末尾が fix で要修正の印がない場合と、merge で修正がない場合を区別する", () => {
  const numbered = review(1, "1. 依存を整理する。");
  numbered.body += "\n<!-- review-verdict: fix -->";
  const footer = "\n\n---\n_Generated by [tool](https://example.invalid/)_";
  const example = review(3, "```md\n" + inside + "\n```");
  const report = weeklyViewpoints(commit, fixture([
    numbered, { ...review(2), body: numbered.body + footer },
    { ...example, body: example.body + "\n<!-- review-verdict: fix -->" },
    { ...review(4), body: review(4).body + "\n<!-- review-verdict: merge -->" },
    { ...review(5), body: review(5, inside).body + "\n<!-- review-verdict: fix -->" + footer },
  ]));
  assert.match(report, /レビュー 2 件を集計/);
  assert.match(report, /欄の抜け 3 件（#1）/);
  assert.doesNotMatch(report, /消す・まとめる候補/);
});

test("全ページからマージ日時順に 20 件を選び、未マージ、重複と 21 件目を数えない", () => {
  const reads: number[] = [];
  const methods = new Set<string>();
  const report = weeklyViewpoints(commit, (method, path) => {
    methods.add(method);
    if (path.startsWith("git/trees/")) return { tree: files, truncated: false };
    if (path.startsWith("pulls?")) {
      if (path.endsWith("page=1")) return Array.from({ length: 100 }, (_, i) => merged(i + 1));
      return [{ number: 101, merged_at: null }, merged(100), { number: 102, merged_at: merged(1).merged_at }, merged(103)];
    }
    const number = Number(path.split("/")[1]);
    if (path.endsWith("page=2")) return [review(1, inside, outside + kind), review(2, inside, outside + kind)];
    reads.push(number);
    if (number !== 103) return [];
    return [review(1, inside, outside + kind), ...Array(99).fill({ user: null })];
  });
  assert.deepEqual([...methods], ["GET"]);
  assert.deepEqual(reads, [103, ...Array.from({ length: 19 }, (_, i) => 100 - i)]);
  assert.match(report, /20 件のマージ.*レビュー 2 件を集計/);
  assert.match(report, /手順の抜け.*2 件（#103）/);
});

test("途中で一覧が取得できなかった場合は集計結果を出さない", () => {
  const api = fixture([review(1, inside)]);
  for (const fail of ["git/trees", "pulls?", "pulls/1/"]) {
    const result = weeklyViewpoints(commit, (method, path) => {
      if (path.startsWith(fail)) throw new Error("HTTP 403");
      return api(method, path);
    });
    assert.match(result, /未集計/);
    assert.doesNotMatch(result, /0 件|候補/);
  }
  assert.match(weeklyViewpoints(commit, () => ({ tree: files, truncated: true })), /未集計/);
});

test("種類に含まれるコメントを報告書の記録と混同せず、履歴や次週の読み取りを変えない", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-weekly-views-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const history = join(dir, "history");
  const previous = join(dir, "previous.md");
  const text = outside + "\n  種類: <!-- whyline-weekly-durations: {} -->";
  const views = weeklyViewpoints(commit, fixture([review(1, inside, text + "\n" + text)]));
  const run: WeeklyRun = { version: 1, ref: "origin/main", commit, startedAt: "2026-12-20T00:00:00Z",
    checkMs: 1000, whylineCheckMs: 200, tests: [{ id: ["a", ["b"], 1], durationMs: 100 }] };
  const report = recordWeekly(history, run, true, undefined, views);
  assert.match(report, /## 観点の見直し/);
  assert.match(report, /欄の抜け 0 件/);
  assert.doesNotMatch(report, /欄の抜け 0 件（/);
  assert.equal(report.match(/<!--/g)?.length, 1);
  assert.ok(report.endsWith(" -->"));
  writeFileSync(previous, report);
  assert.equal(readPrevious(previous).commit, commit);
  assert.deepEqual(JSON.parse(readFileSync(history, "utf8")), run);
  assert.throws(() => recordWeekly(history, run, true, undefined, "a".repeat(65536)), /65,536/);
  assert.deepEqual(JSON.parse(readFileSync(history, "utf8")), run);
});
