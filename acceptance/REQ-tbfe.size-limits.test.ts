// REQ-tbfe: the code that can block a merge (L1) stays short enough to read through, and so does AGENTS.md.
// L1 is the entry point plus every tool whose category is guard or check (docs/spec/design-first.md).
import assert from "node:assert/strict";
import { readFileSync, readdirSync, readlinkSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { parseSync, type Program } from "oxc-parser";

const L1_LIMIT = 300;
const AGENTS_LIMIT = 60;
const l1Categories = new Set(["guard", "check"]);

// Never import code from an earlier report's commit. Check this reading of meta against the live tools below.
function isL1Tool(program: Program): boolean {
  for (const statement of program.body) {
    if (statement.type !== "ExportNamedDeclaration" || statement.declaration?.type !== "VariableDeclaration") continue;
    for (const { id, init } of statement.declaration.declarations) {
      if (id.type !== "Identifier" || id.name !== "meta") continue;
      let value = init;
      while (value?.type === "TSAsExpression" || value?.type === "TSSatisfiesExpression") value = value.expression;
      if (value?.type !== "ObjectExpression") continue;
      for (const field of value.properties) {
        if (field.type === "Property" && field.key.type === "Identifier" && field.key.name === "category" &&
          field.value.type === "Literal" && typeof field.value.value === "string") return l1Categories.has(field.value.value);
      }
    }
  }
  throw new Error("Cannot read the tool's exported meta.category");
}

// Count every file under src/ once, excluding blank and comment-only lines. The test reads the working tree,
// the weekly report reads both audited commits. Over 20% growth in a place asks for a reason or a split, never a failure.
// Stop the weekly comparison after six months without a decision to split based on these counts (#403, #424).
export function sourceLines(root: string) {
  const places = new Map<string, number>();
  const files = new Map<string, number>();
  const l1: string[] = [];
  for (const entry of readdirSync(join(root, "src"), { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const file = join(entry.parentPath, entry.name);
    const path = relative(root, file).split(sep).join("/");
    let place = path.match(/^src\/[^/]+\//)?.[0] ?? "src/ 直下（入口以外）";
    let source = entry.isSymbolicLink() ? readlinkSync(file) : readFileSync(file, "utf8");
    if (/\.[cm]?[jt]sx?$/.test(path)) {
      const { comments, errors, program } = parseSync(path, source);
      assert.deepEqual(errors, [], `${path}: cannot parse`);
      source = comments.reduceRight(
        (text, { start, end }) => text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, "") + text.slice(end), source);
      if (path === "src/main.ts" || (/^src\/tools\/[^/]+\.ts$/.test(path) && isL1Tool(program))) place = "L1";
    } else {
      // CUE uses // for comments and # for definitions. Shell, TOML and mise.lock use # for comments.
      source = source.replace(/\.(sh|toml|lock)$/.test(path) ? /^[ \t]*#.*$/gm : /^[ \t]*\/\/.*$/gm, "");
    }
    if (place === "src/tools/") place = "src/tools/（L1 以外）";
    if (place === "L1") l1.push(path);
    const lines = source.split("\n").filter(line => line.trim()).length;
    files.set(path, lines);
    places.set(place, (places.get(place) ?? 0) + lines);
  }
  return { places, files, l1 };
}

// Importing the counter into the weekly audit must not register tests or change its git environment.
if (import.meta.main) {
  const { KIT, makeRepo } = await import("./run.ts");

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
}
