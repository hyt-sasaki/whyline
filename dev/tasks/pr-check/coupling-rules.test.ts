import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { insertCouplingRules } from "./coupling-rules.ts";

const skills = new URL("../../../.apm/skills/", import.meta.url);
const sample = readFileSync(new URL("issue-pr-artifacts/references/explainer.html", skills), "utf8");
const viewpoint = readFileSync(new URL("design-viewpoints/viewpoints/VIEW-8q3d.coupling-balance.md", skills), "utf8");

test("基準は観点だけに書き、差し込みを繰り返しても増えず、回数が変わると差し替わる", () => {
  assert.match(sample, /<div class="table" data-coupling-rules><\/div>/);
  assert.doesNotMatch(sample, /\d+ 回以上|例外なく/);
  const threshold = /\d+ 回以上/.exec(viewpoint)?.[0];
  assert.ok(threshold);
  const html = insertCouplingRules(sample);
  assert.ok(html.includes(threshold));
  assert.match(html, /<th>強い側<\/th>/);
  assert.match(html, /例外なく<strong>要注意<\/strong>/);
  assert.doesNotMatch(html, /そろえておくもの/);
  assert.equal(insertCouplingRules(html), html);
  const updated = viewpoint.replace(threshold, "123 回以上");
  const next = insertCouplingRules(html, updated);
  assert.ok(next.includes("123 回以上"));
  assert.ok(!next.includes(threshold));
  assert.equal(next, insertCouplingRules(sample, updated));
});

test("差し込みの範囲が消えた観点では、前の基準を残して通さない", () => {
  assert.throws(() => insertCouplingRules(insertCouplingRules(sample), ""), /VIEW-8q3d.*ここから.*ここまで/);
});
