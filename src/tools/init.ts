import { constants, copyFileSync, lstatSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "init", category: "generate" } as const satisfies ToolMeta;

const workflows = new Map([
  ["github", ["ci/github.yml", ".github/workflows/check.yml"]],
]);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const choices = [...workflows.keys(), "none"].join("|");
    if (args.length !== 0 && (args.length !== 2 || args[0] !== "--ci")) {
      throw new Error(`Usage: whyline init [--ci ${choices}]`);
    }
    const ci = args[1] ?? "github";
    const workflow = workflows.get(ci);
    if (!workflow && ci !== "none") throw new Error(`--ci ${JSON.stringify(ci)} は使えません。使える値: ${choices}`);

    const directories = new Set<string>();
    const missing = [
      ["mise.toml", "mise.toml"],
      ["mise.lock", "mise.lock"],
      ["project.cue", "ledger/project.cue"],
      ["paths.cue", "ledger/paths.cue"],
      ...(workflow ? [workflow] : []),
    ].filter(([, target]) => {
      let path = "";
      for (const part of target.split("/").slice(0, -1)) {
        path = join(path, part);
        const entry = lstatSync(path, { throwIfNoEntry: false });
        if (entry && !entry.isDirectory()) throw new Error(`ディレクトリではありません: ${path}`);
        if (!entry) directories.add(path);
      }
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
