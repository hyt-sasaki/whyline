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
import { nodePermissions, type ToolMeta } from "../src/kernel/permissions.ts";
import { KIT, makeRepo } from "./run.ts";

const CATEGORIES = ["guard", "check", "derive", "generate", "query", "effect", "glue"];
const READ_ONLY = ["guard", "check", "derive", "query"];
const TOOLS = join(KIT, "src/tools");

/** Imports in a tool's source that resolve to another file in src/tools, however the path is written. */
const toolImports = (file: string, source: string) =>
  [...source.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']*)["']/g)]
    .map((m) => resolve(dirname(file), m[1]))
    .filter((target) => dirname(target) === TOOLS && target !== file);

/** What a category lets the process do: the permission flags only, in a fixed order. */
const grants = (flags: string[]) => flags.filter((f) => f === "--permission" || f.startsWith("--allow-")).sort();
const flags = (category: string, roots: string[]) => nodePermissions(category as ToolMeta["category"], roots);

// Loaded into every Node process through NODE_OPTIONS; each process reports the flags it was started with.
const MARK = "whyline-exec-argv ";
const SPY = `import { writeSync } from "node:fs";\nwriteSync(2, ${JSON.stringify(MARK)} + JSON.stringify(process.execArgv) + "\\n");\n`;

test("each tool declares one of the seven categories, permissions follow it, and tools do not import each other", async () => {
  // The scan finds each import form and each way to write the path, and ignores the kernel.
  const self = join(TOOLS, "self.ts");
  assert.deepEqual(
    toolImports(self, `import { a } from "./a.ts";\nimport "../tools/b.ts";\nconst c = await import("./c.ts");\nimport { k } from "../kernel/k.ts";\nimport "./self.ts";`),
    ["a.ts", "b.ts", "c.ts"].map((f) => join(TOOLS, f)),
  );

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
