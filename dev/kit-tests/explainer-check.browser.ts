// ブラウザーが要るので、check には入れない。node --test dev/kit-tests/explainer-check.browser.ts で動かす。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { figure } from "../../apm/.apm/skills/whyline-explainer/scripts/figure.ts";
import { check } from "../../apm/.apm/skills/whyline-explainer/scripts/check.ts";
import { run } from "../../apm/.apm/skills/whyline-explainer/scripts/commands.ts";
import type { Edge } from "../../apm/.apm/skills/whyline-explainer/scripts/deps.ts";

const count = "<p>未検証 0 件</p>";
const heading = '<h2 id="checked">確かめたこと</h2>';
const sample = readFileSync(new URL("../../apm/.apm/skills/whyline-explainer/references/explainer.html", import.meta.url), "utf8");

/** 違反があるはずのページを調べ、違反の文を 1 行ずつつないで返す。 */
async function errorsOf(html: string): Promise<string> {
  const { violations } = await check(html);
  assert.notEqual(violations.length, 0, html);
  return violations.join("\n");
}
const passes = async (html: string) => assert.deepEqual((await check(html)).violations, [], html);

test("サンプルは違反なしで通り、図に付けた番号を読める", async () => {
  const { gone: _, ...rest } = await check(sample);
  assert.deepEqual(rest, { violations: [], fixes: [], figure: [1, 2] });
});

test("map が作る枠をそのまま貼ると、4 段の順の検査に通る", async () => {
  const level = () => ({ line: "変わらない" });
  const { html } = figure(["<a>.ts"], { checks: level, decisions: level });
  await passes(`${count}<h2 id="digest">要点</h2>${html}<h2 id="health">健康状態</h2>${heading}`);
});

test("結合ごとに最後の判定を読み、空欄、番号のない直す PR、2 つの答え、答えのない判定を違反にする", async () => {
  const errors = await errorsOf(`${count}${heading}
    <ol class="verdicts">
      <li><b>空欄</b><div class="verdict">様子見</div><p>弱められない：</p><p>備え：テスト</p></li>
      <li><b>番号なし</b><div class="verdict">要注意</div><p>直す PR：後で開きます</p></li>
      <li><b>番号がゼロ</b><div class="verdict">要注意</div><p>直す PR：#0</p></li>
      <li><b>二つ</b><div class="verdict">様子見</div><p>直す PR：#7</p><p>作りすぎ：コマンド</p></li>
      <li><b>変更後</b><div class="verdict">様子見</div><p>直す PR：#7</p><div class="verdict">今 → 要注意</div></li>
    </ol>`);
  for (const name of ["空欄", "番号なし", "番号がゼロ", "二つ", "変更後"]) assert.ok(errors.includes(`結合「${name}」`), errors);
  assert.match(errors, /直す PR：#番号.*弱められない：.*作りすぎ：/);
});

test("判定がないか、「→」の後ろに「問題なし」「様子見」「要注意」がなければ、問題なしとみなさず、書き方を示す", async () => {
  const wrong = ['<div class="verdict">強い・遠い・よく変わる -> 要注意</div><p>直す PR：#7</p>', '<div class="verdict">強い → 注意</div>', '<div class="verdict"></div>', "<p>要注意</p>"];
  const errors = (await errorsOf(`${count}${heading}<ol class="verdicts">${wrong.map((body, i) => `<li><b>線 ${i}</b>${body}</li>`).join("")}</ol>`)).split("\n");
  assert.equal(errors.length, wrong.length, errors.join("\n"));
  for (const [i, error] of errors.entries()) assert.ok(error.startsWith(`結合「線 ${i}」の判定を読めません`) && error.includes("→ の後ろに"), error);
});

test("いまの判定に付いた「直す PR」の番号だけを返す", async () => {
  const { violations, fixes } = await check(sample.replace("</ol>", `
    <li><div class="verdict">要注意</div><p>直す PR：#9</p><div class="verdict">今 → 問題なし</div></li>
    <li><div class="verdict">今 → 様子見</div><p><b>作りすぎ：</b>
      コマンドが増えます。</p></li>
    <li><div class="verdict">要注意</div><p>直す PR：#8</p>
      <div class="verdict">今 → <b>様子見</b></div><p><b>直す PR：</b><a>#12</a></p></li>
    <li><div class="verdict">要注意</div><p>直す PR：#13</p></li>
    </ol><p>例として直す PR：#14 と書きます。</p>`));
  assert.deepEqual({ violations, fixes }, { violations: [], fixes: ["12", "13"] });
});

test("「要点」の図を、コードの健康状態がある解説の最初に求め、4 つの段の抜けと順番の違いを違反にする", async () => {
  const all = ["インターフェース", "動き", "検査", "要件と決定"];
  const health = '<h2 id="health">コードの健康状態</h2>';
  const digest = (...names: string[]) => `<h2 id="digest">要点</h2><div class="map">${names.map((name) => `<div class="level"><b>${name}</b><div>変わらない</div></div>`).join("")}</div>`;
  const page = (body: string) => count + body + heading;

  assert.match(await errorsOf(page(health)), /id が digest の見出しを最初の節に追加し/);
  assert.match(await errorsOf(page(health + digest(...all))), /id が digest の見出しを、最初の節に移して/);
  for (const wrong of [[], all.toReversed(), all.toSpliced(1, 1), ["動き"]]) {
    assert.match(await errorsOf(page(digest(...wrong) + health)), /この順に、省かずに/, wrong.join());
  }
  // 見出しと節を別々の要素で囲んでも、次の h2 までを「要点」の節とする。
  const [title, figure] = digest(...all).split(/(?=<div class="map">)/);
  assert.match(await errorsOf(page(`${title}<section>${health}${figure}</section>`)), /いまはない/);
  await passes(page(`<header>${title}</header><section>${figure}</section><section>${health}</section>`));
  for (const right of [digest(...all) + health, digest("検査") + health, ""]) await passes(page(right));
});

test("h2 は文字を変えても通り、id がない、決めた id にない、重なるときは、使える id を示す", async () => {
  await passes(count + '<h2 id = "how">変え方</h2><h2 id=checked>試したこと</h2>');
  const errors = (await errorsOf(`${count}<h2 id="how">変え方</h2><h2>なし</h2><h2 id="heath">間違い</h2><h2 id="how">重なり</h2>${heading}`)).split("\n");
  assert.equal(errors.length, 3, errors.join("\n"));
  for (const [i, found] of ["「なし」の id（いまはない）", "「間違い」の id（いまはheath）", "「重なり」の id（いまはhow）"].entries()) {
    assert.ok(errors[i].includes(`${found}を、「digest」「background」「how」「health」「checked」のうち`), errors[i]);
  }
});

test("図の番号は「要点」の節だけから読み、文書だけの PR の解説では null にする", async () => {
  const figure = '<div class="level"><b>検査</b><em>2</em><em>1</em><em>強調</em><!-- <em>4</em> --></div>';
  const digest = `<h2 id = "digest">触れた所</h2>${figure}<h2 id="how">ほか</h2><p><em>3</em></p>`;
  assert.deepEqual(await check(count + digest + heading), { violations: [], fixes: [], figure: [1, 2], gone: [] });
  assert.deepEqual(await check(count + heading), { violations: [], fixes: [], figure: null, gone: [] });
});

test("なくなる検査の名前は、「要点」の図の「検査」の段から、囲み方によらずに読む", async () => {
  const level = (name: string, body: string) => `<div class="level"><b>${name}</b><div>${body}</div></div>`;
  const checks = level("検査", '<span class="gone"><em>2</em>a.test.ts</span><div class="gone">2 件：<code>b.test.ts\n  「&lt;題名&gt;」</code></div><span>other.test.ts</span><i class="gone"></i>');
  const { violations, gone } = await check(`${count}<h2 id="digest">要点</h2><div class="map">${level("インターフェース", '<span class="gone">src/a.ts</span>')}${level("動き", "なし")}${checks}${level("要件と決定", "なし")}</div>` +
    `<h2 id="how">ほか</h2><span class="gone">d.test.ts</span>${heading}`);
  assert.deepEqual({ violations, gone }, { violations: [], gone: ["a.test.ts", "2 件：b.test.ts\n  「<題名>」", "b.test.ts\n  「<題名>」"] });
});

test("GitHub に載ると確かめていない属性に値があれば、大文字でも、空白や 0 でも、要素と属性の名前を示す。style に移すと通る", async () => {
  const pointer = count + heading + '<svg viewBox="0 0 16 16"><path pointer-events="none" d="M0 0H16"/></svg>';
  assert.match(await errorsOf(pointer), /<path>.*pointer-events 属性.*CSS.*style.*移す.*消.*載.*確かめ.*一覧.*足/);
  await passes(pointer.replace('pointer-events="none"', 'style="pointer-events:none"'));
  const errors = await errorsOf(count + heading +
    '<p FOO="1" datafoo="0" aria=" ">例</p><svg><pattern patternUnits="userSpaceOnUse"/></svg>');
  for (const name of ["foo", "datafoo", "aria"]) assert.ok(errors.includes(`<p> の ${name} 属性`), errors);
  assert.match(errors, /<pattern>.*patternUnits 属性/i);
});

test("SVG の属性名、data- と aria-、値のない属性、本文のコード例、id と :checked を使う選択肢を通す", async () => {
  await passes(`${count}${heading}
    <svg viewBox="0 0 16 16" preserveAspectRatio="xMidYMid" xmlns:xlink="http://www.w3.org/1999/xlink">
      <defs><linearGradient id="g" gradientUnits="userSpaceOnUse" gradientTransform="rotate(90)"/></defs>
      <use xlink:href="#g"/>
    </svg>
    <button CLASS="a" DATA-Test="0" ARIA-label="例" disabled>答え</button>
    <button disabled="" foo="">例</button><select><option selected>例</option></select>
    <!-- <p foo="1"> --><code>&lt;svg pointer-events="none"&gt;</code>
    <style>#a:checked ~ p { color: green }</style>
    <form><fieldset tabindex="0">
      <input type="radio" name="answer" id="a" checked><label for="a">選ぶ</label><p>正解</p>
      <button>答え</button><textarea>value onclick</textarea>
    </fieldset></form>
    <details name="notes"><summary>例</summary>
      <!-- <input value="0" onclick> <script></script> -->
      <code data-value="0" title="onclick">value="0" onclick &lt;script&gt;</code>
    </details>`);
});

test("value 属性、on で始まる属性、script 要素を、template や form の中でも見つけ、直し方を示す。script は動かさない", async () => {
  for (const [html, ...messages] of [
    ['<input type="radio" name="answer" value="0">', /<input>.*value 属性.*消.*id.*CSS.*:checked/],
    ['<button ONCLICK="" onpointerdown>答え</button>', /<button>.*onclick 属性.*消/, /<button>.*onpointerdown 属性.*消/],
    ["<ScRiPt>document.currentScript.remove()</ScRiPt>", /<script>.*消/],
    ['<template><option VALUE>例</option><svg onload=""></svg></template>', /<option>.*value 属性/, /<svg>.*onload 属性/],
    ['<form onexample foo="1"><input name="localName"><input name="getAttributeNames"><input name="getAttribute"></form>',
      /<form>.*onexample 属性.*消/, /<form>.*foo 属性.*style/],
  ] as [string, ...RegExp[]][]) {
    const errors = await errorsOf(count + heading + html);
    for (const message of messages) assert.match(errors, message);
  }
});

test("確かめたことの見出しと、その前の折りたたまない「未検証 N 件」を求める。0 件も省かない", async () => {
  assert.match(await errorsOf(count + '<p id="checked">確かめたこと</p>'), /id が checked の見出しを追加/);
  for (const html of [
    heading, heading + count, `<details><summary>結果</summary>${count}</details>${heading}`,
    `<p hidden>未検証 1 件</p>${heading}`, `<!-- 未検証 0 件 -->${heading}`, `<p>未検証 N 件</p>${heading}`,
  ]) assert.match(await errorsOf(html), /id が checked の見出しの前.*未検証 N 件.*折りたたまず/);
  await passes('<p>未検証 <strong>12</strong> 件</p><section><h3 id="checked">確かめたこと</h3></section>');
});

test("閉じた details の中の長い出力も両方の幅で見つけ、pre の中で横に送れると通る", async () => {
  const html = `<!doctype html>${count}${heading}
    <details name="logs"><summary>出力</summary>
      <details><summary>詳細</summary><pre>${"x".repeat(200)}</pre></details>
    </details>
    <details name="logs"><summary>別の出力</summary>短い行</details>`;
  const errors = await errorsOf(html);
  for (const width of [360, 900]) assert.match(errors, new RegExp(`幅 ${width}px: ページの横幅`));
  await passes(html.replace("<pre>", '<pre style="overflow-x: auto">'));
});

test("図形の指定、viewBox、四角形の推定、360px だけの横幅を区別して、はみ出しを示す", async () => {
  const errors = await errorsOf(`<!doctype html><meta charset="utf-8"><style>body { margin:0 } .wide { width:420px }</style>
    ${count}${heading}
    <div class="wide">
      <svg id="sample" viewBox="0 0 250 110" width="250">
        <g transform="translate(10 10)">
          <rect id="named" x="12" y="5" width="40" height="45"/>
          <text data-explainer-shape="named" x="15" y="30">named shape overflow</text>
        </g>
        <circle id="round" cx="125" cy="45" r="32"/>
        <text data-explainer-shape="round" x="98" y="24" font-size="16">circle!</text>
        <rect id="guessed" x="170" y="5" width="40" height="30"/>
        <text x="175" y="25">guessed</text>
        <text x="245" y="80">view only overflow</text>
        <text data-explainer-shape="missing" x="10" y="100">invalid binding</text>
      </svg>
    </div>`);
  assert.match(errors, /360px: ページの横幅/);
  assert.doesNotMatch(errors, /900px: ページの横幅/);
  for (const width of [360, 900]) assert.match(errors, new RegExp(`${width}px: SVG .*named shape overflow.*図形 #named.*はみ出`));
  assert.match(errors, /circle!.*図形 #round.*はみ出/);
  assert.match(errors, /guessed.*図形 #guessed.*はみ出/);
  assert.match(errors, /view only overflow.*viewBox.*はみ出/);
  assert.match(errors, /invalid binding.*図形 #missing が見つかりません/);
});

test("いまは収まる文字も、1 割大きくするとはみ出すなら、その条件を付けて示す", async () => {
  // 全角 10 文字の幅は、16px なら 160、1 割大きいと 176。
  const svg = (box: number) => `${count}${heading}<svg viewBox="0 0 300 40" width="300">
    <rect id="box" width="${box}" height="40"/><text y="25" font-size="16">一二三四五六七八九十</text></svg>`;
  const errors = (await errorsOf(svg(168))).split("\n");
  assert.equal(errors.length, 2, errors.join("\n"));
  for (const error of errors) assert.match(error, /幅 \d+px で文字を 1 割大きくすると: SVG .*図形 #box からはみ出/);
  await passes(svg(180));
});

const edge = (from: string, to: string, change: Edge["change"]): Edge => ({ from, to, kind: "file", change });
const edges = [
  edge("src/a.ts", "src/new.ts", "added"), edge("src/b.ts", "src/new.ts", "added"),
  edge("src/a.ts", "src/old.ts", "removed"), edge("src/c.ts", "src/new.ts", "unchanged"),
];
const line = (from: string, to: string, change: string, style = "") =>
  `<line data-from="${from}" data-to="${to}" data-change="${change}" x1="5" y1="5" x2="90" y2="30" stroke="red" style="${style}"/>`;
const map = (...lines: string[]) => `${count}${heading}<svg data-deps-map viewBox="0 0 100 40" width="100">${lines.join("")}</svg>`;
const merged = line("src/a.ts\nsrc/b.ts", "src/new.ts", "added");
const removed = line("src/a.ts", "src/old.ts", "removed");

test("結合の図の線が、1 本にまとめた線も含めて依存の一覧と合えば通る。変わらない依存は、描いても省いてもよい", async () => {
  assert.deepEqual((await check(map(merged, removed), edges)).violations, []);
  assert.deepEqual((await check(map(merged, removed, line("src/c.ts", "src/new.ts", "unchanged")), edges)).violations, []);
  assert.deepEqual((await check(count + heading, [])).violations, []);
});

test("一覧を渡さないとき、線が足りない、余分、重なる、変わり方や向きが違うときを、線ごとに示す", async () => {
  const errorsWith = async (...lines: string[]) => (await check(map(...lines), edges)).violations;
  assert.match(await errorsOf(map(merged, removed)), /--deps <変更前> <変更後>/);
  const missing = (from: string, to: string, change: string) => `結合の図: ${from} → ${to}（一覧では ${change} ですが、図に線がありません）`;
  assert.deepEqual(await errorsWith(line("src/a.ts", "src/new.ts", "added"), removed), [missing("src/b.ts", "src/new.ts", "added")]);
  assert.deepEqual(await errorsWith(merged, removed, line("src/a.ts", "src/x.ts", "added")), ["結合の図: src/a.ts → src/x.ts（依存の一覧にない線です）"]);
  assert.deepEqual(await errorsWith(merged, removed, removed), ["結合の図: src/a.ts → src/old.ts（同じ線が 2 本あります）"]);
  assert.deepEqual(await errorsWith(merged, line("src/a.ts", "src/old.ts", "added")), ["結合の図: src/a.ts → src/old.ts（一覧では removed ですが、図の data-change は added です）"]);
  assert.deepEqual(await errorsWith(merged, line("src/old.ts", "src/a.ts", "removed")),
    ["結合の図: src/old.ts → src/a.ts（依存の一覧にない線です）", missing("src/a.ts", "src/old.ts", "removed")]);
});

test("見えない線は、描いたことにしない", async () => {
  for (const hidden of [
    line("src/a.ts", "src/old.ts", "removed", "stroke:none"), `<g opacity="0">${removed}</g>`,
    ...["stroke:rgb(0 100 0 / 0)", "opacity:0", "stroke-opacity:0", "visibility:hidden", "display:none"].map(style => line("src/a.ts", "src/old.ts", "removed", style)),
  ]) {
    const { violations } = await check(map(merged, hidden), edges);
    assert.equal(violations.length, 2, hidden + violations.join("\n"));
    assert.match(violations[0], /見える線/);
    assert.match(violations[1], /図に線がありません/);
  }
});

test("図と照らし合わせるときは、一覧に入れられなかった import も出す", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-explainer-check-"));
  const cwd = process.cwd();
  t.after(() => { process.chdir(cwd); rmSync(dir, { recursive: true, force: true }); });
  process.chdir(dir);
  mkdirSync("src");
  writeFileSync("src/a.ts", 'import "./gone.ts";');
  writeFileSync("explainer.html", count + heading);
  for (const args of ["init -q", "add src", "-c user.name=t -c user.email=t@example.invalid -c commit.gpgsign=false -c core.hooksPath=/dev/null commit -qm x"]) execFileSync("git", args.split(" "));
  const log = t.mock.method(console, "log", () => {});
  assert.equal(await run(["check", "explainer.html", "--deps", "HEAD", "HEAD"]), 0);
  assert.deepEqual(JSON.parse(String(log.mock.calls.at(-1)?.arguments[0])).unresolved, [{ from: "src/a.ts", import: "./gone.ts", change: "unchanged" }]);
});
