// REQ-ndrt: every tool declares exactly one category in `meta`, the runtime permissions come from
// that category, and a tool that imports another tool fails this test.
// The seven categories and what the read-only ones may do are in docs/spec/design-first.md.
// One test on purpose: while REQ-ndrt is pending, every pending test must fail, and the import scan
// alone passes today because no tool imports another yet.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseSync, Visitor, type Node } from "oxc-parser";
import { nodePermissions, type ToolMeta } from "../src/kernel/permissions.ts";
import { KIT, makeRepo } from "./run.ts";

const CATEGORIES = ["guard", "check", "derive", "generate", "query", "effect", "glue"];
const READ_ONLY = ["guard", "check", "derive", "query"];
const TOOLS = join(KIT, "src/tools");

/**
 * Module specifiers in a tool's source that resolve to another file in src/tools, however they are written.
 * Read from the syntax tree, so comments and quoting do not matter. A specifier that could load anything
 * (not a fixed string, an absolute path, a URL, node:module) is reported as written.
 */
// Every segment starts with a letter or digit, so a subpath cannot climb out of the package with "..".
const PACKAGE = /^(node:)?@?[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/;
function toolImports(file: string, source: string): string[] {
  const { program, errors } = parseSync(file, source);
  assert.deepEqual(errors, [], `${file}: cannot parse`);
  const found: string[] = [];
  const module = (node: Node | null | undefined) => {
    if (!node) return;
    const value = node.type === "Literal" && typeof node.value === "string" ? node.value
      : node.type === "TemplateLiteral" && !node.expressions.length ? node.quasis[0].value.cooked : undefined;
    if (typeof value !== "string") return void found.push(source.slice(node.start, node.end));
    // Only two kinds of specifier are allowed: a package or Node built-in other than node:module (which can build
    // a loader this scan cannot follow), and a relative path that leaves src/tools. Anything else is reported:
    // an absolute path or a URL in any spelling can name another tool.
    if (PACKAGE.test(value) && !/^(node:)?module$/.test(value)) return;
    if (!/^\.\.?\//.test(value)) return void found.push(value);
    // Node resolves a relative specifier as a URL, so a query or fragment is not part of the file path.
    // resolve() then folds repeated slashes, which Node also treats as one.
    const target = resolve(fileURLToPath(new URL(value, pathToFileURL(file))));
    if (dirname(target) === TOOLS && target !== file) found.push(target);
  };
  new Visitor({
    ImportDeclaration: (node) => module(node.source),
    ExportNamedDeclaration: (node) => module(node.source),
    ExportAllDeclaration: (node) => module(node.source),
    ImportExpression: (node) => module(node.source),
    TSExternalModuleReference: (node) => module(node.expression),
    CallExpression: (node) => {
      if (node.callee.type === "Identifier" && node.callee.name === "require") module(node.arguments[0]);
    },
  }).visit(program);
  return found;
}

/** What a category lets the process do: the permission flags only, in a fixed order. */
const grants = (flags: string[]) => flags.filter((f) => f === "--permission" || f.startsWith("--allow-")).sort();
const flags = (category: string, roots: string[]) => nodePermissions(category as ToolMeta["category"], roots);

// Loaded into every Node process through NODE_OPTIONS; each process reports the flags it was started with.
const MARK = "whyline-exec-argv ";
const SPY = `import { writeSync } from "node:fs";\nwriteSync(2, ${JSON.stringify(MARK)} + JSON.stringify(process.execArgv) + "\\n");\n`;

test("each tool declares one of the seven categories, permissions follow it, and tools do not import each other", async () => {
  // The scan finds each way to load a module and each way to write the path, and ignores the kernel and packages.
  const self = join(TOOLS, "self.ts");
  const sample = [
    `import { a } from "./a.ts";`, `import "../tools/b.ts";`, `const c = await import("./c.ts");`,
    `import /* why */ "./d.ts";`, "await import(`./e.ts`);", `export * from "./f.ts";`, `export { g } from "./g.ts";`, "await import(`./j.ts?v=2026/12#x`);", `import ".//m.ts";`,
    `await import(name);`, `await import("/kit/src/tools/h.ts");`, `import "file:///kit/src/tools/i.ts";`, `import { createRequire } from "node:module";`, `await import("FILE:///kit/src/tools/k.ts");`, `import "oxigraph/../../src/tools/l.ts";`,
    `import { k } from "../kernel/k.ts";`, `import "./self.ts";`, `import { test } from "node:test";`, `const text = 'import "./h.ts"';`,
  ].join("\n");
  assert.deepEqual(toolImports(self, sample), [...["a", "b", "c", "d", "e", "f", "g", "j", "m"].map((f) => join(TOOLS, `${f}.ts`)), "name", "/kit/src/tools/h.ts", "file:///kit/src/tools/i.ts", "node:module", "FILE:///kit/src/tools/k.ts", "oxigraph/../../src/tools/l.ts"]);

  const files = readdirSync(TOOLS).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 0, "no tools found in src/tools");
  const tools: { name: string; category: string }[] = [];
  for (const file of files) {
    const { meta } = (await import(join(TOOLS, file))) as { meta?: { name?: unknown; category?: unknown } };
    assert.ok(meta, `${file}: no exported meta`);
    assert.equal(meta.name, file.replace(/\.ts$/, ""), `${file}: meta.name must be the file name`);
    assert.ok(
      typeof meta.category === "string" && CATEGORIES.includes(meta.category),
      `${file}: category "${String(meta.category)}" is not one of ${CATEGORIES.join(", ")}`,
    );
    tools.push({ name: meta.name as string, category: meta.category });
    assert.deepEqual(toolImports(join(TOOLS, file), readFileSync(join(TOOLS, file), "utf8")), [], `${file}: a tool must not import another tool`);
  }

  // Every category has permissions, so a new tool needs no entry of its own.
  const roots = ["/project", "/kit"];
  for (const category of CATEGORIES) assert.ok(Array.isArray(flags(category, roots)), `${category}: no permissions`);
  // The read-only categories may read the roots and run cue and git, and nothing else.
  const readOnly = ["--allow-child-process", "--allow-fs-read=/kit", "--allow-fs-read=/project", "--permission"];
  for (const category of READ_ONLY) assert.deepEqual(grants(flags(category, roots)), readOnly, `${category}: wrong permissions`);
  // generate adds writing, and only inside the project.
  assert.deepEqual(grants(flags("generate", roots)), [...readOnly, "--allow-fs-write=/project"].sort());

  // The flags live in one place: the entry point and the tools take them from the category (DEC-ey9c).
  for (const path of ["src/main.ts", "package.json", ...files.map((f) => `src/tools/${f}`)]) {
    assert.doesNotMatch(readFileSync(join(KIT, path), "utf8"), /--permission|--allow-/, `${path}: permission flags belong in src/kernel/permissions.ts`);
  }

  // The entry point starts each tool with the flags of its category. The first report is the entry point itself.
  for (const { name, category } of tools) {
    const project = makeRepo({ "spy.mjs": SPY }, { git: false });
    const run = spawnSync(process.execPath, [join(KIT, "src/main.ts"), name], {
      cwd: project, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: `--import=${join(project, "spy.mjs")}` },
    });
    const reports = run.stderr.split("\n").filter((l) => l.startsWith(MARK)).map((l) => JSON.parse(l.slice(MARK.length)) as string[]);
    assert.ok(reports.length >= 2, `${name}: the entry point did not start the tool as a separate process:\n${run.stderr}`);
    assert.deepEqual(reports[1], flags(category, [project, KIT]), `${name}: not started with the flags of "${category}"`);
  }
});
