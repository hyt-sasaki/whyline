import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { tokens } from "./dashboard/tokens.ts";

const sampleFile = ".apm/skills/issue-pr-artifacts/references/explainer.html";

function themes(text: string) {
  const source = text.replace(/\/\*[^]*?\*\//g, comment => comment.replace(/[^\n]/g, " "));
  const roots = [...source.matchAll(/:root\s*\{[^}]*\}/g)];
  assert.equal(roots.length, 2, "明るい画面と暗い画面の :root が必要です");
  assert.match(source.slice(0, roots[1].index), /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*$/);
  return roots.map(root => {
    const line = (offset: number) => source.slice(0, root.index + offset).split("\n").length;
    const colors = new Map<string, { value: string; line: number }>();
    for (const match of root[0].matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) {
      colors.set(match[1], { value: match[2].trim(), line: line(match.index) });
    }
    return { colors, line: line(0) };
  });
}

test("explainer の青・赤・緑の文字色と背景色が明暗ともにロードマップと一致する", () => {
  const [light, dark] = themes(tokens);
  const [lightSample, darkSample] = themes(readFileSync(new URL("../" + sampleFile, import.meta.url), "utf8"));
  // 灰はロードマップに同じ色がないため照合しない。
  const names = {
    "--blue": "--accent", "--blue-bg": "--accent-bg",
    "--red": "--bad", "--red-bg": "--bad-bg",
    "--green": "--ok", "--green-bg": "--ok-bg",
  };
  const errors: string[] = [];
  for (const [screen, dashboard, sample] of [
    ["明るい画面", light.colors, lightSample],
    ["暗い画面", new Map([...light.colors, ...dark.colors]), darkSample],
  ] as const) {
    for (const [name, token] of Object.entries(names)) {
      const raw = dashboard.get(token)?.value;
      assert.ok(raw, `tokens.ts に ${token} がありません`);
      const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(raw)?.[1];
      const value = ref ? dashboard.get(ref)?.value : raw;
      assert.ok(value, `tokens.ts に ${ref} がありません`);
      const actual = sample.colors.get(name);
      if (actual?.value !== value) {
        const location = `${sampleFile}:${actual?.line ?? sample.line}`;
        errors.push(`${location}（${screen}）にコピーしてください\n${name}: ${value};`);
      }
    }
  }
  assert.equal(errors.length, 0, errors.join("\n"));
});
