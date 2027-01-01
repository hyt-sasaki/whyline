import { execFileSync } from "node:child_process";
import { relative } from "node:path";
import { gitOutput } from "./external/git.ts";

// Skills placed by APM are not ours to edit. Everything else this repository runs has to have types.
const files = gitOutput(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"]).split("\0")
  .filter(file => !/^\.(?:agents|claude)\//.test(file));
const checked = new Set(execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", ".", "--listFilesOnly"], { encoding: "utf8" })
  .split(/\r?\n/).map(file => relative(process.cwd(), file)));
const errors = files.flatMap(file => {
  if (/\.(?:[cm]?js|jsx|cts)$/.test(file)) {
    return [`${file}: TypeScript で書き、.ts か .mts にする。利用者の node_modules で動くファイルは、変換したものを配る`];
  }
  return /\.m?tsx?$/.test(file) && !checked.has(file) ? [`${file}: 型検査の対象にない。tsconfig.json の include に足す`] : [];
});
if (!checked.size) throw new Error("型検査の対象が 0 件です。");
for (const error of errors) console.error(error);
if (errors.length) process.exitCode = 1;
