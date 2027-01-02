import assert from "node:assert/strict";
import { test } from "node:test";
import type { Api } from "../../modules/github/api.ts";
import { readOpenedPulls } from "../../modules/github/issues.ts";
import { weeklyWords } from "./weekly-words.ts";

const now = Date.parse("2027-01-11T03:00:00Z");
const pull = (number: number, record: string, body = "", more = {}) => ({
  number, title: `題名 ${number}`, body: body + "\n" + record, user: { login: "hyt-sasaki" }, pull_request: {},
  created_at: new Date(now - 86_400_000).toISOString(), ...more,
});
const record = (words: string, fixed = "はい") => `<!-- 試し読み: 直した=${fixed} 言葉=${words} -->`;

const lists: Record<string, string> = {
  "flag.txt": "道具\tツール\n", "flag-patterns.txt": "写し（コピー）\t写し(?=[をが])\n", "allow.txt": "# 説明\n健康状態\n",
};
function report(pulls: unknown[], at = now, files: (ref: string) => string = ref => lists[ref.split("/")[1]]) {
  const api: Api = () => pulls;
  return weeklyWords(at, "HEAD", (from, to) => readOpenedPulls(from, to, api), files);
}

const six = [
  pull(1, record("壱、弐、参、四つ、五つ、六つ"), "## 壱\n前の文。**五つ**を使う文。後の文。"),
  pull(2, record("弐、参、四つ、五つ、六つ"), "## 六つ"), pull(3, record("参、四つ、五つ、六つ")),
  pull(4, record("四つ、五つ、六つ")), pull(5, record("五つ、六つ")), pull(6, record("六つ。", "いいえ")), pull(7, ""),
];
const rows = (summary: string) => [...summary.matchAll(/^ {2}- 「(.+?)」\u3000PR (\d+) 本\u3000使われた文：(.+)$/gm)].map(row => row.slice(1));
const last = "  - すべての PR の記録は `words.jsonl` にあります。この Issue の Artifacts に載せてください。";
const ask = "1 個ずつに言い換えの案を書き足し、言い換えるか残すかを管理者に選んでもらってください。";

test("分かりにくいとされた言葉が 6 個あると、使った PR の多い順に 5 個だけを報告に出し、全部の PR と言葉を words.jsonl に残す", () => {
  const { summary, files } = report(six);
  const lines = summary[0].split("\n");
  assert.equal(lines[0], `この 7 日の試し読みで、分かりにくいとされた言葉は 6 個です。そのうち、PR の本数が多い 5 個を示します。${ask}`);
  const none = "いまの本文にはありません（直して消えたか、記録と本文で書き方が違います）";
  assert.deepEqual(rows(summary[0]), [["六つ", "6", "見出し 六つ"], ["五つ", "5", "五つ を使う文。"], ["四つ", "4", none], ["参", "3", none], ["弐", "2", none]]);
  assert.match(lines[6], /^ {2}- 管理者が選んだら、.*flag\.txt.*allow\.txt.*同じ PR で足してください。$/);
  assert.deepEqual(lines.slice(7), ["  - 試し読みの記録がない PR は 1 本です。", last]);

  const saved = files!["words.jsonl"].trimEnd().split("\n").map(line => JSON.parse(line) as { pr: number });
  assert.deepEqual(saved.map(({ pr }) => pr), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(saved[0], { pr: 1, checked: true, fixed: true, words: [
    { word: "壱", sentence: "## 壱" }, ...["弐", "参", "四つ"].map(word => ({ word, sentence: null })),
    { word: "五つ", sentence: "**五つ**を使う文。" }, { word: "六つ", sentence: null },
  ] });
  assert.deepEqual(saved.slice(5), [{ pr: 6, checked: true, fixed: false, words: [{ word: "六つ", sentence: null }] }, { pr: 7, checked: false }]);
});

test("分かりにくいとされた言葉が 5 個なら、選んだことを書かずに全部を出す", () => {
  const { summary } = report([pull(1, record("壱、弐、参、四つ、五つ"))]);
  assert.equal(summary[0].split("\n")[0], `この 7 日の試し読みで、分かりにくいとされた言葉は 5 個です。${ask}`);
  assert.equal(rows(summary[0]).length, 5);
  assert.match(summary[0], /\n {2}- 試し読みの記録がない PR は 0 本です。\n/);
});

test("長い URL、画像、制御文字、タグが使われた文にあっても、words.jsonl は Artifacts に載せて読み戻せる形にする", () => {
  const url = "https://example.com/" + "a".repeat(200);
  const body = `![図](${url})と\u0007照合する <img src=x> \\u0007。`;
  const { files } = report([pull(1, record("照合"), body), pull(2, record("照合"), "前の文。" + body)]);
  const text = files!["words.jsonl"];
  for (const [part] of text.matchAll(/https?:\/\/\S*/g)) assert.ok(Buffer.byteLength(part) < 100, part);
  assert.doesNotMatch(text, /!\[|<|\\u0007|\u0007/);
  const sentences = text.trimEnd().split("\n").map(line => (JSON.parse(line) as { words: { sentence: string }[] }).words[0].sentence);
  assert.equal(new Set(sentences).size, 1, "同じ文は、どの PR でも同じ形になる");
  assert.equal(sentences[0], `[図](${url.slice(0, 80)}… と 照合する <img src=x> \\u0007。`);
});

test("一覧にある言葉と、残すと決めた言葉は報告に出さず、words.jsonl には残す。記録のない PR があれば、その本数を出す", () => {
  const { summary, files } = report([pull(1, record("道具、写し、健康状態")), pull(2, ""), pull(3, record("なし"))]);
  assert.equal(summary[0], "この 7 日の試し読みで、分かりにくいとされた言葉：なし\n  - 試し読みの記録がない PR は 1 本です。\n" + last);
  assert.deepEqual([...files!["words.jsonl"].matchAll(/"word":"(.*?)"/g)].map(([, word]) => word), ["道具", "写し", "健康状態"]);
});

test("7 日より前の PR、Issue、リポジトリ所有者ではない人の PR は読まない", () => {
  const old = new Date(now - 7.01 * 86_400_000).toISOString();
  const { summary } = report([
    pull(1, record("壱"), "", { created_at: old }), pull(2, record("弐"), "", { pull_request: undefined }),
    pull(3, record("参"), "", { user: { login: "someone" } }),
  ]);
  assert.deepEqual(summary, ["この 7 日の試し読みで、分かりにくいとされた言葉：なし\n" + last]);
});

test("試し読みを始めて 28 日たつと、続けるかを決める 3 つの数を出し、直した PR が 10 本に 1 本より少なければやめるよう勧める", () => {
  const later = Date.parse("2027-01-26T12:30:49Z");
  const files = (ref: string) => ref.startsWith("HEAD:") || !ref.endsWith("flag.txt") ? lists[ref.split("/")[1]] : "前からある\t言い換え\n";
  const added = (ref: string) => ref === "HEAD:.yomiyasu-words/flag.txt" ? "前からある\t言い換え\n道具\tツール\n窓口\tモジュール\n" : files(ref);
  const pulls = (fixed: number, all: number) => Array.from({ length: all }, (_, i) => pull(i + 1, record(i ? "なし" : "道具", i < fixed ? "はい" : "いいえ")));
  assert.equal(report(pulls(1, 11), later - 1, added).summary.length, 1);
  assert.equal(report(pulls(1, 11), later, added).summary[1], [
    "試し読みを始めて 28 日たちました。続けるか、やめるかを管理者に決めてもらってください。文を直した PR が 10 本に 1 本より少ないので、やめることを勧めます。",
    "  - 試し読みをした PR は 11 本です。そのうち文を直した PR は 1 本です。",
    "  - 試し読みで見つかり、管理者が言い換えると選んだ言葉は 1 個です。",
    "  - 試し読みでは見つからず、管理者が読んで気づいた言葉は 1 個です。",
  ].join("\n"));
  assert.doesNotMatch(report(pulls(1, 10), later, added).summary[1], /やめることを勧めます/);
});

test("PR か言葉の一覧を読めないか、一覧に書き間違いの行があれば未集計とし、words.jsonl を作らない", () => {
  const expected = ["未集計 試し読みで分かりにくいとされた言葉"];
  const offline = () => { throw new Error("offline"); };
  const typo = (ref: string) => ref.endsWith("/flag.txt") ? "道具 ツール\n" : lists[ref.split("/")[1]];
  for (const { summary, files } of [weeklyWords(now, "HEAD", offline, () => ""), report([], now, offline), report([], now, typo)]) {
    assert.deepEqual(summary, expected);
    assert.equal(files, undefined);
  }
});
