import assert from "node:assert/strict";
import { readFileSync, readdirSync, readlinkSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parseSync, type Program } from "oxc-parser";

export const l1Categories: ReadonlySet<string> = new Set(["guard", "check"]);

// Never import code from an earlier report's commit. The SPEC-tbfe test checks this reading of meta against the live tools.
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
