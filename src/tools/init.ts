import { constants, copyFileSync, lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "init", category: "generate" } as const satisfies ToolMeta;

// Check each directory without following links into another project.
function ensureDirectory(path: string) {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) mkdirSync(path);
}

function addFile(path: string, contents?: string) {
  const existing = lstatSync(path, { throwIfNoEntry: false });
  if (existing?.isFile() || existing?.isSymbolicLink()) return;
  if (contents === undefined) {
    const source = join(import.meta.dirname, "../../src/template", basename(path));
    copyFileSync(source, path, constants.COPYFILE_EXCL);
  } else {
    writeFileSync(path, contents, { flag: "wx" });
  }
}

function init(args: string[]) {
  if (args.length === 0) {
    ensureDirectory("ledger");
    for (const path of ["mise.toml", "mise.lock", "ledger/project.cue", "ledger/paths.cue"]) addFile(path);
    return;
  }

  const [command, name] = args;
  if (args.length !== 2 || command !== "area" || !name.trim() || name === "." || name === ".." ||
      name.toLowerCase() === ".git" || /[\\/]/.test(name)) {
    throw new Error("Usage: whyline init [area <name>]");
  }
  const root = join("src", name);
  ensureDirectory("src");
  ensureDirectory(root);
  for (const layer of ["domain", "app", "adapters"]) {
    ensureDirectory(join(root, layer));
    // Git does not keep empty directories.
    addFile(join(root, layer, ".gitkeep"), "");
  }
  addFile(join(root, "index.ts"), "export {};\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    init(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
