import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { styles } from "./style.ts";
import { tokens } from "./tokens.ts";

// CSS の宣言と HTML/SVG の属性を調べる。Issue の番号やセレクターの #abc は色ではない。
function directValues(source: string) {
  const errors: string[] = [];
  const css = source.replace(/\/\*[^]*?\*\//g, "");
  const declarations = /(?:^|[\s{;"'`])([\w-]+)\s*:\s*([^;{}"'`]+)|\b(color|fill|stroke|font-size)\s*=\s*["']([^"']+)/gim;
  for (const [, property, raw, attribute, attr] of css.matchAll(declarations)) {
    const name = (property ?? attribute).toLowerCase();
    const value = (raw ?? attr).trim();
    const rest = value.replace(/var\(\s*--[\w-]+\s*\)|!important|\b(?:currentColor|inherit|none)\b/gi, "").trim();
    if (!rest) continue;
    if (name === "font-size" || (name === "font" && /(?:\d(?:[a-z]+|%)|\b(?:small|medium|large)\b)/i.test(rest))) {
      errors.push(`文字の大きさ ${name}: ${value}`);
    } else if (/^--|^(?:[\w-]+-)?color$|^(?:fill|stroke|background(?:-image)?|border(?:-(?:top|bottom|left|right|inline|block|start|end))*|outline|box-shadow|text-shadow)$/.test(name)) {
      const other = rest.replace(/\b(?:solid|dashed|dotted|double|inset|outset|groove|ridge|hidden|thin|medium|thick)\b|[-.\d]+(?:[a-z]+|%)?/gi, "");
      if (/#|[a-z]/i.test(other)) errors.push(`色 ${name}: ${value}`);
    }
  }
  return errors;
}

test("色・文字の大きさの直書きは CSS の短縮形や HTML の属性でも見つける", () => {
  assert.deepEqual(directValues(`#abc { color:var(--text); border:1px solid var(--line); font-size:var(--body); }
    <path fill="none" stroke="currentColor"/> <a href="#abc">#123</a>`), []);
  for (const css of ["color:red", "--ink:#345", "background: rgb(20 30 40)", "border:1px solid navy",
    "outline: 1px dashed hsl(210deg 5% 70%)", 'fill="#aaa"', 'style="font-size:.8rem"', "font:600 1em/1.4 system-ui",
    "font-size:clamp(1rem, 3vw, 2rem)", "font-size:var(--unknown, 15px)"]) {
    assert.equal(directValues(css).length, 1, css);
  }
});

test("tokens.ts 以外では色と文字の大きさに名前を使う", () => {
  const files = process.argv.slice(2);
  const targets = files.length ? files : readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" })
    .filter(file => file !== "tokens.ts" && /\.(?:ts|css|html|svg)$/.test(file) && !/\.(?:test|browser)\.ts$/.test(file))
    .map(file => join(import.meta.dirname, file));
  const errors = targets.flatMap(file => directValues(readFileSync(file, "utf8")).map(e => `${file} ${e}`));
  assert.equal(errors.length, 0, errors.join("\n"));
});

test("部品の CSS が元の値を直接参照せず、明暗の両方で意味か部品の名前を解決できる", () => {
  const css = styles.replace(tokens, "");
  const names = [...css.matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]).filter(name => name !== "--level");
  assert.ok(names.includes("--bar-active"));
  const themes = [...tokens.matchAll(/:root\s*{([^}]+)}/g)].map(m => m[1]);
  assert.equal(themes.length, 2);
  const [light, dark] = themes;
  for (const theme of [light, light + dark]) {
    const declarations = new Map([...theme.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]));
    for (const name of new Set(names)) assert.match(declarations.get(name) ?? "", /var\(--/, name);
    for (const [, ref] of theme.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(declarations.has(ref), ref);
  }
});
