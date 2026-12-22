// REQ-ndrt: every tool declares exactly one category in `meta`, the runtime permissions come from
// that category, and a tool that imports another tool fails this test.
// The seven categories and what the read-only ones may do are in docs/spec/design-first.md.
// One test on purpose: while REQ-ndrt is pending, every pending test must fail, and the import scan
// alone passes today because no tool imports another yet.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { nodePermissions, type ToolMeta } from "../src/kernel/permissions.ts";
import { KIT } from "./run.ts";

const CATEGORIES = ["guard", "check", "derive", "generate", "query", "effect", "glue"];
const READ_ONLY = ["guard", "check", "derive", "query"];
const TOOLS = join(KIT, "src/tools");
const ROOTS = ["/project", "/kit"];

/** Relative imports that stay inside src/tools: `from "./x.ts"`, `import "./x.ts"`, `import("./x.ts")`. */
const siblingImports = (source: string) =>
  [...source.matchAll(/(?:from|import)\s*\(?\s*["'](\.\/[^"']+)["']/g)].map((m) => m[1]);

const flags = (category: string) => nodePermissions(category as ToolMeta["category"], ROOTS);

test("each tool declares one of the seven categories, permissions follow it, and tools do not import each other", async () => {
  // The scan itself finds each import form.
  assert.deepEqual(
    siblingImports(`import { a } from "./a.ts";\nimport "./b.ts";\nconst c = await import("./c.ts");\nimport { k } from "../kernel/k.ts";`),
    ["./a.ts", "./b.ts", "./c.ts"],
  );

  const files = readdirSync(TOOLS).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 0, "no tools found in src/tools");
  for (const file of files) {
    const { meta } = (await import(join(TOOLS, file))) as { meta?: { name?: unknown; category?: unknown } };
    assert.ok(meta, `${file}: no exported meta`);
    assert.equal(meta.name, file.replace(/\.ts$/, ""), `${file}: meta.name must be the file name`);
    assert.ok(
      typeof meta.category === "string" && CATEGORIES.includes(meta.category),
      `${file}: category "${String(meta.category)}" is not one of ${CATEGORIES.join(", ")}`,
    );
    assert.deepEqual(siblingImports(readFileSync(join(TOOLS, file), "utf8")), [], `${file}: a tool must not import another tool`);
  }

  // Every category has permissions, so a new tool needs no entry of its own.
  for (const category of CATEGORIES) assert.ok(Array.isArray(flags(category)), `${category}: no permissions`);
  // The read-only categories share one set: read the roots, run cue and git, write nothing.
  for (const category of READ_ONLY) {
    assert.deepEqual(flags(category), flags("check"), `${category}: must match check`);
    assert.ok(flags(category).includes("--permission"), `${category}: runs without --permission`);
    assert.ok(!flags(category).some((f) => f.startsWith("--allow-fs-write")), `${category}: may not write`);
  }
  // generate adds writing, and only inside the project.
  assert.deepEqual(flags("generate").filter((f) => f.startsWith("--allow-fs-write")), ["--allow-fs-write=/project"]);

  // The flags live in one place: the entry point and the tools take them from the category (DEC-ey9c).
  for (const path of ["src/main.ts", "package.json", ...files.map((f) => `src/tools/${f}`)]) {
    assert.doesNotMatch(readFileSync(join(KIT, path), "utf8"), /--permission|--allow-/, `${path}: permission flags belong in src/kernel/permissions.ts`);
  }
});
