import { constants, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "init", category: "generate" } as const satisfies ToolMeta;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw new Error("Usage: whyline init");
    const entries = ["mise.toml", "mise.lock", "ledger"];
    for (const entry of entries) {
      if (existsSync(entry)) throw new Error(`すでにあるため上書きしません: ${entry}`);
    }
    mkdirSync("ledger");
    const template = join(import.meta.dirname, "../../src/template");
    for (const [source, target] of [
      ["mise.toml", "mise.toml"],
      ["mise.lock", "mise.lock"],
      ["project.cue", "ledger/project.cue"],
      ["paths.cue", "ledger/paths.cue"],
    ]) {
      copyFileSync(join(template, source), target, constants.COPYFILE_EXCL);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
