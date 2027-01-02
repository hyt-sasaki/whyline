// SPEC-tbfe: the code that can block a merge (L1) stays short enough to read through, and so does AGENTS.md.
// L1 is the entry point plus every tool whose category is guard or check.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { agentsLines, l1Categories, sizeLimits, sourceLines } from "../dev/modules/external/source-lines.ts";
import { KIT, makeRepo } from "../test-support/run.ts";

const L1_LIMIT = 300;
const AGENTS_LIMIT = 60;

test("マージを止めるコード（L1）と AGENTS.md は、行数の上限に収まる", async (t) => {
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
    `the L1 scripts have ${total} lines of code, over ${L1_LIMIT}: ${l1.map(path => `${path} ${files.get(path)}`).join(", ")}. Shorten them, or change the limit in SPEC-tbfe with a decision`);

  const agents = agentsLines(readFileSync(join(KIT, "AGENTS.md"), "utf8"));
  t.diagnostic(`AGENTS.md ${agents} / ${AGENTS_LIMIT} lines`);
  assert.ok(agents <= AGENTS_LIMIT, `AGENTS.md has ${agents} lines, over ${AGENTS_LIMIT}. Move details to the files it links to`);
});

test("公開ページが、このファイルから同じ上限を読める", () => {
  const files = readdirSync(join(KIT, "acceptance")).map(file => `acceptance/${file}`);
  const limits = sizeLimits(files, path => readFileSync(join(KIT, path), "utf8"));
  assert.deepEqual(limits, { agents: AGENTS_LIMIT, l1: L1_LIMIT });
});

test("新しいフォルダーや TypeScript 以外のファイルがあっても、src/ の各ファイルの行数を 1 つの場所にだけ数える", () => {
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
