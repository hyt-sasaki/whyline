import { constants, copyFileSync, lstatSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "init", category: "generate" } as const satisfies ToolMeta;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw new Error("Usage: whyline init");
    const directories = ["ledger", ".github", ".github/workflows"].filter((path) => {
      const entry = lstatSync(path, { throwIfNoEntry: false });
      if (entry && !entry.isDirectory()) throw new Error(`ディレクトリではありません: ${path}`);
      return !entry;
    });
    const missing = [
      ["mise.toml", "mise.toml"],
      ["mise.lock", "mise.lock"],
      ["project.cue", "ledger/project.cue"],
      ["paths.cue", "ledger/paths.cue"],
      ["check.yml", ".github/workflows/check.yml"],
    ].filter(([, target]) => {
      const entry = lstatSync(target, { throwIfNoEntry: false });
      if (entry && !entry.isFile()) throw new Error(`通常のファイルではありません: ${target}`);
      return !entry;
    });
    for (const path of directories) mkdirSync(path);
    const template = join(import.meta.dirname, "../../src/template");
    for (const [source, target] of missing) {
      copyFileSync(join(template, source), target, constants.COPYFILE_EXCL);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
