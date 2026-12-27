// REQ-tbfe: the code that can block a merge (L1) stays short enough to read through, and so does AGENTS.md.
// L1 is the entry point plus every tool whose category is guard or check (docs/spec/design-first.md).
// The shared kernel is counted apart and only reported.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseSync } from "oxc-parser";
import { KIT } from "./run.ts";

const L1_LIMIT = 300;
const AGENTS_LIMIT = 60;

/** Lines that hold code: blank lines and lines with nothing but a comment are left out. */
function codeLines(source: string): number {
  const { comments, errors } = parseSync("source.ts", source);
  assert.deepEqual(errors, []);
  const code = comments.reduceRight(
    (text, { start, end }) => text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, "") + text.slice(end), source);
  return code.split("\n").filter((line) => line.trim()).length;
}

const read = (path: string) => readFileSync(join(KIT, path), "utf8");
const count = (paths: string[]) => new Map(paths.map((path) => [path, codeLines(read(path))]));
const total = (counts: Map<string, number>) => [...counts.values()].reduce((a, b) => a + b, 0);
const list = (dir: string) => readdirSync(join(KIT, dir)).filter((file) => file.endsWith(".ts")).map((file) => `${dir}/${file}`);

test("the L1 scripts and AGENTS.md stay within their line limits", async (t) => {
  assert.equal(codeLines('// a\n\nconst a = "// b"; // c\n/* d\n   e */ const b = 1;\n/* f */\n'), 2);

  const l1 = ["src/main.ts"];
  for (const path of list("src/tools")) {
    const { meta } = (await import(join(KIT, path))) as { meta: { category: string } };
    if (["guard", "check"].includes(meta.category)) l1.push(path);
  }
  assert.ok(l1.includes("src/tools/check.ts") && l1.includes("src/tools/guard.ts"), `L1 tools not found: ${l1.join(", ")}`);
  const counts = count(l1);
  t.diagnostic(`L1 ${total(counts)} / ${L1_LIMIT} lines, kernel ${total(count(list("src/kernel")))} lines (no limit)`);
  assert.ok(total(counts) <= L1_LIMIT,
    `the L1 scripts have ${total(counts)} lines of code, over ${L1_LIMIT}: ${[...counts].map(([path, n]) => `${path} ${n}`).join(", ")}. Shorten them, or change the limit in REQ-tbfe with a decision`);

  const agents = read("AGENTS.md").replace(/\n$/, "").split("\n").length;
  assert.ok(agents <= AGENTS_LIMIT, `AGENTS.md has ${agents} lines, over ${AGENTS_LIMIT}. Move details to the files it links to`);
});
