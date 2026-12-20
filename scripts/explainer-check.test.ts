import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const check = join(import.meta.dirname, "explainer-check.ts");

function run(file: string) {
  const result = spawnSync(process.execPath, [check, file], { encoding: "utf8", timeout: 45_000 });
  assert.ifError(result.error);
  return result;
}

test("PR #99 の 72cb85c の説明資料では publish-status が箱からはみ出す", () => {
  const result = run(join(import.meta.dirname, "explainer-check-fixtures/pr99-72cb85c.html"));
  assert.equal(result.status, 1, result.stderr);
  for (const width of [360, 900]) assert.match(result.stderr, new RegExp(`${width}px: SVG .*publish-status.*箱.*はみ出`));
});

test("PR #99 の図の文字を分けて箱に収めると両幅で通る", () => {
  const result = run(join(import.meta.dirname, "explainer-check-fixtures/pr99-fixed.html"));
  assert.equal(result.status, 0, result.stderr);
  for (const width of [360, 900]) assert.match(result.stdout, new RegExp(`${width}px: はみ出しなし`));
});

test("箱の指定・viewBox・360px だけのページのはみ出しを区別する", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-explainer-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "overflow.html");
  writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>body { margin:0 } .wide { width:420px }</style>
    <div class="wide">
      <svg id="sample" viewBox="0 0 250 110" width="250">
        <g transform="translate(10 10)">
          <rect id="named" x="12" y="5" width="40" height="45"/>
          <text data-explainer-box="named" x="15" y="30">named box overflow</text>
        </g>
        <circle id="round" cx="125" cy="45" r="32"/>
        <text data-explainer-box="round" x="98" y="24" font-size="16">circle!</text>
        <text x="245" y="80">view only overflow</text>
        <text data-explainer-box="missing" x="10" y="100">invalid binding</text>
      </svg>
    </div>`);
  const result = run(file);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /360px: ページの横幅/);
  assert.doesNotMatch(result.stderr, /900px: ページの横幅/);
  assert.match(result.stderr, /named box overflow.*箱 #named.*はみ出/);
  assert.match(result.stderr, /circle!.*箱 #round.*はみ出/);
  assert.match(result.stderr, /view only overflow.*viewBox.*はみ出/);
  assert.match(result.stderr, /invalid binding.*箱 #missing が見つかりません/);
});
