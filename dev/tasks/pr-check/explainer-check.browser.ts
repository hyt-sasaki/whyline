import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const check = join(import.meta.dirname, "explainer-check.ts");

const count = "<p>未検証 0 件</p>";
const heading = '<h2 id="checked">確かめたこと</h2>';

function run(html: string, ...flags: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-explainer-test-"));
  try {
    const file = join(dir, "explainer.html");
    writeFileSync(file, html);
    const result = spawnSync(process.execPath, [check, file, ...flags], { encoding: "utf8", timeout: 45_000 });
    assert.ifError(result.error);
    return { ...result, checked: readFileSync(file, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("結合ごとに最後の判定を読み、理由だけ、空欄、複数の答え、基準の書き写しを拒む", () => {
  const result = run(`${count}${heading}
    <p>3 つがそろえば、例外なく要注意です。</p>
    <ol class="verdicts">
      <li><b>旧式</b><div class="verdict">強い・遠い → 要注意</div><p>このままにする理由：範囲外</p></li>
      <li><b>空欄</b><div class="verdict">様子見</div><p>弱められない：</p><p>備え：テスト</p></li>
      <li><b>番号なし</b><div class="verdict">要注意</div><p>直す PR：後で開きます</p></li>
      <li><b>番号がゼロ</b><div class="verdict">要注意</div><p>直す PR：#0</p></li>
      <li><b>二つ</b><div class="verdict">様子見</div><p>直す PR：#7</p><p>作りすぎ：コマンド</p></li>
      <li><b>変更後</b><div class="verdict">様子見</div><p>直す PR：#7</p><div class="verdict">今 → 要注意</div></li>
    </ol>`);
  assert.equal(result.status, 1, result.stderr);
  for (const name of ["旧式", "空欄", "番号なし", "番号がゼロ", "二つ", "変更後"]) {
    assert.ok(result.stderr.includes(`結合「${name}」`), result.stderr);
  }
  assert.match(result.stderr, /data-coupling-rules.*VIEW-8q3d/);
  assert.match(result.stderr, /直す PR：#番号.*弱められない：.*作りすぎ：/);
});

test("結合の基準をサンプルに差し込み、最後の判定の直す PR だけを掲載用に渡す", t => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-fixes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const report = join(dir, "report.json");
  const sample = readFileSync(new URL("../../../.apm/skills/issue-pr-artifacts/references/explainer.html", import.meta.url), "utf8");
  const html = sample.replace("</ol>", `
    <li><div class="verdict">要注意</div><p>直す PR：#9</p><div class="verdict">今 → 問題なし</div></li>
    <li><div class="verdict">今 → 様子見</div><p><b>作りすぎ：</b>
      コマンドが増えます。</p></li>
    <li><div class="verdict">要注意</div><p>このままにする理由：以前</p>
      <div class="verdict">今 → <b>様子見</b></div><p><b>直す PR：</b><a>#12</a></p></li>
    <li><div class="verdict">要注意</div><p>直す PR：#13</p></li>
    </ol><p>例として直す PR：#14 と書きます。</p>`);
  const result = run(html, "--report", report);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.checked, /<th>強い側<\/th>/);
  const { gone, ...rest } = JSON.parse(readFileSync(report, "utf8")) as { gone: string[] };
  assert.deepEqual(rest, { fixes: ["12", "13"], figure: [1, 2] });
  assert.ok(gone.includes("tsconfig.json"), "代わりがあって青にしたものも、「なくなる」の名前に入れる");
});

// 過去の図を使うテストにも、今の資料に必要な件数と見出しを添える。昔の節は h3 に下げ、id を求められないようにする。
function example(name: string) {
  const html = readFileSync(join(import.meta.dirname, "explainer-check-fixtures", name), "utf8");
  return html.replace(/(<\/?)h2/g, "$1h3").replace("</html>", `${count}${heading}</html>`);
}

test("「要点」の図を、コードの健康状態がある資料の最初に求め、4 つの段の抜けと順番の違いを拒む", () => {
  const all = ["インターフェース", "動き", "検査", "要件と決定"];
  const health = '<h2 id="health">コードの健康状態</h2>';
  const digest = (...names: string[]) => `<h2 id="digest">要点</h2><div class="map">${names.map((name) => `<div class="level"><b>${name}</b><div>変わらない</div></div>`).join("")}</div>`;
  const errorsOf = (body: string) => run(count + body + heading).stderr.split("\n").filter((line) => line.includes("digest"));

  assert.match(errorsOf(health).join(), /id が digest の見出しを最初の節に追加し、mise run summary:diff/);
  assert.match(errorsOf(health + digest(...all)).join(), /id が digest の見出しを、最初の節に移して/);
  for (const wrong of [[], all.toReversed(), all.toSpliced(1, 1), ["動き"]]) {
    assert.match(errorsOf(digest(...wrong) + health).join(), /この順に、省かずに/, wrong.join());
  }
  for (const right of [digest(...all) + health, digest("検査") + health, ""]) {
    assert.deepEqual(errorsOf(right), [], right);
  }
});

test("h2 は文字を変えても通り、id がない、サンプルにない、重なるときは、使える id を示して拒む", () => {
  const right = run(count + '<h2 id = "how">変え方</h2><h2 id=checked>試したこと</h2>');
  assert.equal(right.status, 0, right.stderr);
  const wrong = run(`${count}<h2 id="how">変え方</h2><h2>なし</h2><h2 id="heath">間違い</h2><h2 id="how">重なり</h2>${heading}`);
  assert.equal(wrong.status, 1, wrong.stderr);
  const errors = wrong.stderr.trim().split("\n");
  assert.equal(errors.length, 3, wrong.stderr);
  for (const [i, found] of ["「なし」の id（いまはない）", "「間違い」の id（いまはheath）", "「重なり」の id（いまはhow）"].entries()) {
    assert.ok(errors[i].includes(`${found}を、「digest」「background」「how」「health」「checked」のうち`), errors[i]);
  }
});

test("掲載の処理に渡す図の番号は「要点」の節だけから読み、文書だけの PR のページでは null にする", t => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-figure-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const figureOf = (name: string, html: string) => {
    const report = join(dir, name);
    const result = run(count + html + heading, "--report", report);
    assert.equal(result.status, 0, result.stderr);
    return (JSON.parse(readFileSync(report, "utf8")) as { figure: unknown }).figure;
  };
  const figure = '<div class="level"><b>検査</b><em>2</em><em>1</em><em>強調</em><!-- <em>4</em> --></div>';
  assert.deepEqual(figureOf("digest", `<h2 id = "digest">触れた所</h2>${figure}<h2 id="how">ほか</h2><p><em>3</em></p>`), [1, 2]);
  assert.equal(figureOf("docs", ""), null);
});

test("掲載の処理に渡す赤い名前は、「要点」の図の「検査」の段から、囲み方によらずに読む", t => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-gone-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const report = join(dir, "report.json");
  const level = (name: string, body: string) => `<div class="level"><b>${name}</b><div>${body}</div></div>`;
  const checks = level("検査", '<span class="gone"><em>2</em>a.test.ts</span><div class="gone">2 件：<code>b.test.ts\n  「&lt;題名&gt;」</code></div><span>other.test.ts</span><i class="gone"></i>');
  const result = run(`${count}<h2 id="digest">要点</h2><div class="map">${level("インターフェース", '<span class="gone">src/a.ts</span>')}${level("動き", "なし")}${checks}${level("要件と決定", "なし")}</div>` +
    `<h2 id="how">ほか</h2><span class="gone">d.test.ts</span>${heading}`, "--report", report);
  assert.equal(result.status, 0, result.stderr);
  const { gone } = JSON.parse(readFileSync(report, "utf8")) as { gone: string[] };
  assert.deepEqual(gone, ["a.test.ts", "2 件：b.test.ts\n  「<題名>」", "b.test.ts\n  「<題名>」"]);
});

test("SVG の pointer-events は拒否し、style に移すと通る", () => {
  const html = count + heading + '<svg viewBox="0 0 16 16"><path pointer-events="none" d="M0 0H16"/></svg>';
  const result = run(html);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /<path>.*pointer-events 属性.*CSS.*style.*移す.*消.*載.*確かめ.*一覧.*足/);
  const fixed = run(html.replace('pointer-events="none"', 'style="pointer-events:none"'));
  assert.equal(fixed.status, 0, fixed.stderr);
});

test("一覧にない属性を大文字でも検出し、空白や 0 も値として扱う", () => {
  const result = run(count + heading +
    '<p FOO="1" datafoo="0" aria=" ">例</p><svg><pattern patternUnits="userSpaceOnUse"/></svg>');
  assert.equal(result.status, 1, result.stderr);
  for (const name of ["foo", "datafoo", "aria"]) assert.ok(result.stderr.includes(`<p> の ${name} 属性`), result.stderr);
  assert.match(result.stderr, /<pattern>.*patternUnits 属性/i);
});

test("SVG の属性名、data- と aria-、値のない属性、本文のコード例を通す", () => {
  const result = run(`${count}${heading}
    <svg viewBox="0 0 16 16" preserveAspectRatio="xMidYMid" xmlns:xlink="http://www.w3.org/1999/xlink">
      <defs><linearGradient id="g" gradientUnits="userSpaceOnUse" gradientTransform="rotate(90)"/></defs>
      <use xlink:href="#g"/>
    </svg>
    <button CLASS="a" DATA-Test="0" ARIA-label="例" disabled>答え</button>
    <button disabled="" foo="">例</button><select><option selected>例</option></select>
    <!-- <p foo="1"> --><code>&lt;svg pointer-events="none"&gt;</code>`);
  assert.equal(result.status, 0, result.stderr);
});

test("ラジオボタンの value を見つけ、選択肢を見分ける方法を示す", () => {
  const result = run(count + heading + '<input type="radio" name="answer" value="0">');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /<input>.*value 属性.*消.*id.*CSS.*:checked/);
});

test("on で始まる属性は大文字でも、要素名と個々の属性名を示す", () => {
  const result = run(count + heading + '<button ONCLICK="" onpointerdown>答え</button>');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /<button>.*onclick 属性.*消/);
  assert.match(result.stderr, /<button>.*onpointerdown 属性.*消/);
});

test("自分を消す script も実行せずに見つける", () => {
  const result = run(count + heading + "<ScRiPt>document.currentScript.remove()</ScRiPt>");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /<script>.*消/);
});

test("template の中や input 以外の要素でも属性を調べる", () => {
  const result = run(count + heading + '<template><option VALUE>例</option><svg onload=""></svg></template>');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /<option>.*value 属性/);
  assert.match(result.stderr, /<svg>.*onload 属性/);
});

test("入力欄の name が form のプロパティと重なっても属性を調べる", () => {
  const result = run(count + heading +
    '<form onexample foo="1"><input name="localName"><input name="getAttributeNames"><input name="getAttribute"></form>');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /<form>.*onexample 属性.*消/);
  assert.match(result.stderr, /<form>.*foo 属性.*style/);
});

test("id と :checked を使う答え合わせ、コメントや本文に書いた例は通る", () => {
  const result = run(`${count}${heading}
    <style>#a:checked ~ p { color: green }</style>
    <form><fieldset tabindex="0">
      <input type="radio" name="answer" id="a" checked><label for="a">選ぶ</label><p>正解</p>
      <button>答え</button><select><option>例</option></select><textarea>value onclick</textarea>
    </fieldset></form>
    <details name="notes"><summary>例</summary>
      <!-- <input value="0" onclick> <script></script> -->
      <code data-value="0" title="onclick">value="0" onclick &lt;script&gt;</code>
    </details>`);
  assert.equal(result.status, 0, result.stderr);
});

test("確認の記録は、id を本文に付けただけでは足りず、見出しに直すと通る", () => {
  const result = run(count + '<p id="checked">確かめたこと</p>');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /id が checked の見出しを追加/);
  const fixed = run(count + heading);
  assert.equal(fixed.status, 0, fixed.stderr);
});

test("未検証の件数を見出しの前に折りたたまずに示す。0 件も省かない", () => {
  for (const html of [
    heading, heading + count, `<details><summary>結果</summary>${count}</details>${heading}`,
    `<p hidden>未検証 1 件</p>${heading}`, `<!-- 未検証 0 件 -->${heading}`,
    `<p>未検証 N 件</p>${heading}`,
  ]) {
    const result = run(html);
    assert.equal(result.status, 1, html + result.stderr);
    assert.match(result.stderr, /id が checked の見出しの前.*未検証 N 件.*折りたたまず/);
  }
  const fixed = run('<p>未検証 <strong>12</strong> 件</p><section><h3 id="checked">確かめたこと</h3></section>');
  assert.equal(fixed.status, 0, fixed.stderr);
});

test("閉じた details の中の長い出力も両幅で検出し、pre 内で横に送れると通る", () => {
  const html = `<!doctype html>${count}${heading}
    <details name="logs"><summary>出力</summary>
      <details><summary>詳細</summary><pre>${"x".repeat(200)}</pre></details>
    </details>
    <details name="logs"><summary>別の出力</summary>短い行</details>`;
  const result = run(html);
  assert.equal(result.status, 1, result.stderr);
  for (const width of [360, 900]) assert.match(result.stderr, new RegExp(`${width}px: ページの横幅`));
  const fixed = run(html.replace("<pre>", '<pre style="overflow-x: auto">'));
  assert.equal(fixed.status, 0, fixed.stderr);
});

test("図形からはみ出す長い見出しを両幅で報告する", () => {
  const result = run(example("text-overflows-shape.html"));
  assert.equal(result.status, 1, result.stderr);
  for (const width of [360, 900]) assert.match(result.stderr, new RegExp(`${width}px: SVG .*publish-status.*図形.*はみ出`));
});

test("見出しが図形に収まると両幅で通る", () => {
  const result = run(example("text-fits-shape.html"));
  assert.equal(result.status, 0, result.stderr);
  for (const width of [360, 900]) assert.match(result.stdout, new RegExp(`${width}px: はみ出しなし`));
});

test("図形の指定・viewBox・360px だけのページのはみ出しを区別する", () => {
  const result = run(`<!doctype html><meta charset="utf-8"><style>body { margin:0 } .wide { width:420px }</style>
    ${count}${heading}
    <div class="wide">
      <svg id="sample" viewBox="0 0 250 110" width="250">
        <g transform="translate(10 10)">
          <rect id="named" x="12" y="5" width="40" height="45"/>
          <text data-explainer-shape="named" x="15" y="30">named shape overflow</text>
        </g>
        <circle id="round" cx="125" cy="45" r="32"/>
        <text data-explainer-shape="round" x="98" y="24" font-size="16">circle!</text>
        <text x="245" y="80">view only overflow</text>
        <text data-explainer-shape="missing" x="10" y="100">invalid binding</text>
      </svg>
    </div>`);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /360px: ページの横幅/);
  assert.doesNotMatch(result.stderr, /900px: ページの横幅/);
  assert.match(result.stderr, /named shape overflow.*図形 #named.*はみ出/);
  assert.match(result.stderr, /circle!.*図形 #round.*はみ出/);
  assert.match(result.stderr, /view only overflow.*viewBox.*はみ出/);
  assert.match(result.stderr, /invalid binding.*図形 #missing が見つかりません/);
});


const history = example("evaluability-map.html");
const refs = ["--deps", "a4e10c8", "be17e7a"];

test("evaluability.ts の切り出しの地図は依存差分と一致する", () => {
  const result = run(history, ...refs);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /900px: はみ出しなし/);
});

const edge = /<path data-from="src\/main\.ts" data-to="src\/kernel\/evaluability\.ts"[^>]*\/>/;
for (const [title, change, diagnostic] of [
  ["増えた辺がない地図を拒否する", (html: string) => html.replace(edge, ""),
    "src/main.ts → src/kernel/evaluability.ts（added の辺が図にない）"],
  ["依存差分にない辺を描いた地図を拒否する", (html: string) => html.replace("</svg>",
    '<line data-from="src/main.ts" data-to="src/sandbox.ts" data-change="added" x1="6" y1="6" x2="8" y2="8" stroke="green"/>\n</svg>'),
    "src/main.ts → src/sandbox.ts（依存差分の JSON にない辺）"],
  ["増えた辺に removed と書いた地図を拒否する", (html: string) => html.replace(edge,
    (path) => path.replace('data-change="added"', 'data-change="removed"')),
    "src/main.ts → src/kernel/evaluability.ts（data-change は added、図は removed）"],
  ["依存の向きが逆の地図を拒否する", (html: string) => html.replace(edge,
    (path) => path.replace('data-from="src/main.ts" data-to="src/kernel/evaluability.ts"',
      'data-from="src/kernel/evaluability.ts" data-to="src/main.ts"')),
    "src/kernel/evaluability.ts → src/main.ts（依存差分の JSON にない辺）"],
] as const) {
  test(title, () => {
    const updated = change(history);
    assert.notEqual(updated, history);
    const result = run(updated, ...refs);
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes(diagnostic), result.stderr);
  });
}

test("照合する基点と変更後を渡さずに依存の地図を検査すると失敗する", () => {
  const result = run(history);
  assert.equal(result.status, 1, result.stderr);
  assert.ok(result.stderr.includes("--deps <base> <head>"));
});


test("描画されない線を増えた依存として数えない", () => {
  const examples: [RegExp, (path: string) => string][] = [
    [edge, (path) => path.replace("/>", ' style="stroke:none;fill:none"/>')],
    [/<path data-from="src\/sandbox\.ts"[^>]*\/>/, (path) => '<g opacity="0">' + path + "</g>"],
    [/<path data-from="src\/kernel\/graph\.ts"[^>]*\/>/, (path) => path.replace("/>", ' style="stroke:rgb(0 100 0 / 0)"/>')],
    [/<path data-from="src\/tools\/check\.ts"[^>]*data-change="added"[^>]*\/>/, (path) => path.replace("/>", ' opacity="0"/>')],
    [/<path data-from="src\/tools\/init\.ts"[^>]*\/>/, (path) => path.replace("/>", ' style="stroke-opacity:0"/>')],
  ];
  let modified = history;
  for (const [pattern, makeInvisible] of examples) {
    const next = modified.replace(pattern, makeInvisible);
    assert.notEqual(next, modified);
    modified = next;
  }
  const result = run(modified, ...refs);
  assert.equal(result.status, 1, result.stderr);
  for (const from of ["src/main.ts", "src/sandbox.ts", "src/kernel/graph.ts", "src/tools/check.ts", "src/tools/init.ts"]) {
    assert.ok(result.stderr.includes(`${from} → src/kernel/evaluability.ts（added の辺が図にない）`), result.stderr);
  }
});
