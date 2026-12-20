import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const check = join(import.meta.dirname, "explainer-check.ts");

function run(file: string, ...flags: string[]) {
  const result = spawnSync(process.execPath, [check, file, ...flags], { encoding: "utf8", timeout: 45_000 });
  assert.ifError(result.error);
  return result;
}

test("図形からはみ出す長い見出しを両幅で報告する", () => {
  const result = run(join(import.meta.dirname, "explainer-check-fixtures/text-overflows-shape.html"));
  assert.equal(result.status, 1, result.stderr);
  for (const width of [360, 900]) assert.match(result.stderr, new RegExp(`${width}px: SVG .*publish-status.*図形.*はみ出`));
});

test("見出しが図形に収まると両幅で通る", () => {
  const result = run(join(import.meta.dirname, "explainer-check-fixtures/text-fits-shape.html"));
  assert.equal(result.status, 0, result.stderr);
  for (const width of [360, 900]) assert.match(result.stdout, new RegExp(`${width}px: はみ出しなし`));
});

test("図形の指定・viewBox・360px だけのページのはみ出しを区別する", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-explainer-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "overflow.html");
  writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>body { margin:0 } .wide { width:420px }</style>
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
  const result = run(file);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /360px: ページの横幅/);
  assert.doesNotMatch(result.stderr, /900px: ページの横幅/);
  assert.match(result.stderr, /named shape overflow.*図形 #named.*はみ出/);
  assert.match(result.stderr, /circle!.*図形 #round.*はみ出/);
  assert.match(result.stderr, /view only overflow.*viewBox.*はみ出/);
  assert.match(result.stderr, /invalid binding.*図形 #missing が見つかりません/);
});


const history = join(import.meta.dirname, "explainer-check-fixtures/evaluability-map.html");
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
  test(title, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "whyline-deps-map-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const html = readFileSync(history, "utf8");
    const file = join(dir, "map.html");
    const updated = change(html);
    assert.notEqual(updated, html);
    writeFileSync(file, updated);
    const result = run(file, ...refs);
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes(diagnostic), result.stderr);
  });
}

test("照合する基点と変更後を渡さずに依存の地図を検査すると失敗する", () => {
  const result = run(history);
  assert.equal(result.status, 1, result.stderr);
  assert.ok(result.stderr.includes("--deps <base> <head>"));
});


test("描画されない線を増えた依存として数えない", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-unpainted-edge-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "unpainted.html");
  const html = readFileSync(history, "utf8");
  const examples: [RegExp, (path: string) => string][] = [
    [edge, (path) => path.replace("/>", ' style="stroke:none;fill:none"/>')],
    [/<path data-from="src\/sandbox\.ts"[^>]*\/>/, (path) => '<g opacity="0">' + path + "</g>"],
    [/<path data-from="src\/kernel\/graph\.ts"[^>]*\/>/, (path) => path.replace("/>", ' style="stroke:rgb(0 100 0 / 0)"/>')],
    [/<path data-from="src\/tools\/check\.ts"[^>]*data-change="added"[^>]*\/>/, (path) => path.replace("/>", ' opacity="0"/>')],
    [/<path data-from="src\/tools\/init\.ts"[^>]*\/>/, (path) => path.replace("/>", ' style="stroke-opacity:0"/>')],
  ];
  let modified = html;
  for (const [pattern, makeInvisible] of examples) {
    const next = modified.replace(pattern, makeInvisible);
    assert.notEqual(next, modified);
    modified = next;
  }
  writeFileSync(file, modified);
  const result = run(file, ...refs);
  assert.equal(result.status, 1, result.stderr);
  for (const from of ["src/main.ts", "src/sandbox.ts", "src/kernel/graph.ts", "src/tools/check.ts", "src/tools/init.ts"]) {
    assert.ok(result.stderr.includes(`${from} → src/kernel/evaluability.ts（added の辺が図にない）`), result.stderr);
  }
});
