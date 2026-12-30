// REQ-tbfe: the code that can block a merge (L1) stays short enough to read through, and so does AGENTS.md.
// L1 is the entry point plus every tool whose category is guard or check (docs/spec/design-first.md).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { l1Categories, sourceLines } from "../dev/external/source-lines.ts";
import { KIT, makeRepo } from "./run.ts";

const L1_LIMIT = 300;
const AGENTS_LIMIT = 60;

test("the L1 scripts and AGENTS.md stay within their line limits", async (t) => {
  const { places, files, l1 } = sourceLines(KIT);
  const expected = ["src/main.ts"];
  for (const file of readdirSync(join(KIT, "src/tools")).filter(file => file.endsWith(".ts"))) {
    const path = `src/tools/${file}`;
    const { meta } = (await import(join(KIT, path))) as { meta: { category: string } };
    if (l1Categories.has(meta.category)) expected.push(path);
  }
  assert.deepEqual(l1.sort(), expected.sort());
  assert.ok(l1.includes("src/tools/check.ts") && l1.includes("src/tools/guard.ts"), `L1 tools not found: ${l1.join(", ")}`);
  const total = places.get("L1")!;
  t.diagnostic(`L1 ${total} / ${L1_LIMIT} lines`);
  for (const [place, lines] of [...places].sort(([a], [b]) => a.localeCompare(b))) {
    if (place !== "L1") t.diagnostic(`${place} ${lines} lines (no limit)`);
  }
  assert.ok(total <= L1_LIMIT,
    `the L1 scripts have ${total} lines of code, over ${L1_LIMIT}: ${l1.map(path => `${path} ${files.get(path)}`).join(", ")}. Shorten them, or change the limit in REQ-tbfe with a decision`);

  const agents = readFileSync(join(KIT, "AGENTS.md"), "utf8").replace(/\n$/, "").split("\n").length;
  assert.ok(agents <= AGENTS_LIMIT, `AGENTS.md has ${agents} lines, over ${AGENTS_LIMIT}. Move details to the files it links to`);
});

test("each src file contributes to exactly one place, including new folders and non-TypeScript files", () => {
  const sample = {
    "src/main.ts": '// a\n\nconst a = "// b"; // c\n/* d\n   e */ const b = 1;\n/* f */\n',
    "src/tools/extra.ts": 'export const meta = { category: "check" };',
    "src/tools/query.ts": 'export const meta = { category: "query" };',
    "src/kernel/env.sh": "# comment\n\necho ok\n",
    "src/external/io.ts": "void 0;\n".repeat(301),
    "src/new/nested/a.ts": "/* only a comment */",
    "src/new/b.cue": "// comment\n#Name: string\n",
    "src/helper.ts": "export {};\n",
  };
  const { places, files } = sourceLines(makeRepo(sample, { git: false }));
  assert.deepEqual([...files.keys()].sort(), Object.keys(sample).sort());
  assert.deepEqual(Object.fromEntries(places), {
    L1: 3, "src/tools/（L1 以外）": 1, "src/kernel/": 1, "src/external/": 301, "src/new/": 1, "src/ 直下（入口以外）": 1,
  });
});
