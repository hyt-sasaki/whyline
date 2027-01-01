import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CannotEvaluate } from "../external/cannot-evaluate.ts";
import { kitVersion } from "../external/kit-package.ts";
import { reportStop, unusableArgs } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "init", category: "generate", usage: "whyline init [--ci github|none]" } as const satisfies ToolMeta;

const workflows = new Map([
  ["github", ["ci/github.yml", ".github/workflows/check.yml"]],
]);

const again = (path: string) => `${path} を別の場所に移すか消してから、whyline init をもう一度実行してください。`;

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 0 && (args.length !== 2 || args[0] !== "--ci")) {
      throw unusableArgs(meta, args);
    }
    const ci = args[1] ?? "github";
    const workflow = workflows.get(ci);
    if (!workflow && ci !== "none") throw unusableArgs(meta, args);

    const directories = new Set<string>();
    const targets = [
      ["mise.toml", "mise.toml"],
      ["mise.lock", "mise.lock"],
      ["project.cue", "ledger/project.cue"],
      ["paths.cue", "ledger/paths.cue"],
      ...(workflow ? [workflow] : []),
    ];
    const missing = targets.filter(([, target]) => {
      let path = "";
      for (const part of target.split("/").slice(0, -1)) {
        path = join(path, part);
        const entry = lstatSync(path, { throwIfNoEntry: false });
        if (entry && !entry.isDirectory()) throw new CannotEvaluate(`ディレクトリではありません: ${path}`, again(path));
        if (!entry) directories.add(path);
      }
      const entry = lstatSync(target, { throwIfNoEntry: false });
      if (entry && !entry.isFile()) throw new CannotEvaluate(`通常のファイルではありません: ${target}`, again(target));
      return !entry;
    });
    for (const path of directories) mkdirSync(path);
    const template = join(import.meta.dirname, "../../src/template");
    for (const [source, target] of missing) {
      const text = readFileSync(join(template, source), "utf8").replaceAll("<whyline のバージョン>", () => kitVersion());
      writeFileSync(target, text, { flag: "wx" });
    }
    const created = missing.map(([, target]) => target);
    console.log(JSON.stringify({
      created,
      kept: targets.map(([, target]) => target).filter((target) => !created.includes(target)),
      next_step: "mise.toml の中身を確かめて mise trust と mise install を実行し、main に最初のコミットを作ってから、mise run check を実行してください。",
    }));
  } catch (error) {
    process.exitCode = reportStop(error);
  }
}
