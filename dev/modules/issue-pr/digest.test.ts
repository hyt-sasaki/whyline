import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { digestProblems, figureNumbers } from "./digest.ts";

const all: [string, string][] = [
  ["変わった動き", "なし"], ["弱めた検査", "0 件"], ["インターフェース", "なし"], ["次に予定している変更", "予定なし"],
  ["AI が自分で決めたこと", "① 名前は 20 文字まで。\n  ② 終了コードは 1。"], ["変わった要件と決定", "なし"],
];
const digest = (items = all) => `## 何に困っていたか\n\n困った。\n\n## 要点\n\n${items.map(([name, text]) => `- **${name}：** ${text}`).join("\n")}\n\n## 動いた証拠\n\n- **例：** ③\n`;
const without = (name: string) => all.filter(([item]) => item !== name);
const replaced = (name: string, text: string) => all.map(([item, old]): [string, string] => [item, item === name ? text : old]);

test("PR の本文の「要点」に、足りない項目、違う順番、空欄、図と違う番号があれば、直し方を返す", () => {
  const cases: [string, string | null, RegExp[]][] = [
    ["本文がない", null, [/前に「## 要点」を足して/]],
    ["節がない", "## 動いた証拠\n", [/前に「## 要点」を足して/]],
    ["節がコメントの中にある", `<!--\n${digest()}\n-->`, [/前に「## 要点」を足して/]],
    ["「動いた証拠」のあとにある", "## 動いた証拠\n\n" + digest(), [/前に「## 要点」を足して/]],
    ["項目がない", digest([]), [/省かずに書いてください（いまはない）/, /番号が、PR の本文（なし）と図（①、②）で違います/]],
    ["項目が 1 つ足りない", digest(without("インターフェース")), [/（いまは「変わった動き」「弱めた検査」「次に予定している変更」/]],
    ["順番が違う", digest(all.toReversed()), [/この順に、省かずに/]],
    ["空欄がある", digest(replaced("変わった動き", "")), [/「変わった動き」に中身を書いて/]],
    ["コメントだけを残す", digest(replaced("変わった要件と決定", "<!-- ID と、前後の文 -->")), [/「変わった要件と決定」に中身を書いて/]],
    ["番号が足りない", digest(replaced("AI が自分で決めたこと", "① だけ")), [/番号が、PR の本文（①）と図（①、②）で違います/]],
    ["全部そろう", digest(), []],
    ["GitHub の画面で保存した改行", digest().replaceAll("\n", "\r\n"), []],
  ];
  for (const [name, body, expected] of cases) {
    const problems = digestProblems(body, [1, 2]);
    assert.equal(problems.length, expected.length, `${name}: ${problems.join("\n")}`);
    for (const [i, pattern] of expected.entries()) assert.match(problems[i], pattern, name);
  }
  assert.deepEqual(digestProblems(digest([["弱めた検査", "消した：0 件"]]), []), [], "差分を読む場所だけを変えた PR");
  assert.deepEqual(digestProblems(digest()), [], "図がなければ、番号は比べない");
});

test("テンプレートをそのまま出すと、6 項目とも空欄として知らせる", () => {
  const template = readFileSync(new URL("../../../.github/pull_request_template.md", import.meta.url), "utf8");
  const problems = digestProblems(template);
  assert.equal(problems.length, all.length, problems.join("\n"));
  for (const [i, [name]] of all.entries()) assert.match(problems[i], new RegExp(`「${name}」に中身を書いて`));
});

test("図の番号は「要点」の節だけから読み、文書だけの PR のページには求めない", () => {
  const sample = readFileSync(new URL("../../../.apm/skills/issue-pr-artifacts/references/explainer.html", import.meta.url), "utf8");
  assert.deepEqual(figureNumbers(sample), [1, 2]);
  assert.deepEqual(figureNumbers(sample.replace('id="digest"', "")), [], "サンプルのコードの健康状態だけでも求める");
  assert.deepEqual(figureNumbers('<h2 id="digest">触れた所</h2><em>2</em><em>1</em><!-- <em>4</em> --><h2 id="how">ほか</h2><em>3</em>'), [1, 2]);
  assert.deepEqual(figureNumbers('<h2 class="a" id=health>コードの状態</h2><em>1</em>'), []);
  assert.equal(figureNumbers('<h2 data-id="digest" id="checked">要点</h2>'), undefined);
});
