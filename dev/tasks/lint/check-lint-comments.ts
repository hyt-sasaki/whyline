import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseSync } from "oxc-parser";

// Check the start of each comment line, including /// and decorated block comments.
const directive = /^[\s*/]*((?:oxlint|eslint)-(?:disable|enable)(?:-(?:next-)?line)?|@ts-(?:ignore|nocheck))/gim;

function checkFile(file: string): number {
  const source = readFileSync(file, "utf8");
  const { comments, errors } = parseSync(file, source);
  if (errors.length) throw new Error(`${file} を構文解析できません: ${errors[0].message}`);
  let count = 0;
  for (const { start, value } of comments) {
    for (const match of value.matchAll(directive)) {
      // The parser omits the opening // or /* from value.
      const offset = start + 2 + match.index + match[0].length - match[1].length;
      const lines = source.slice(0, offset).split(/\r\n?|[\n\u2028\u2029]/);
      console.error(`${file}:${lines.length}:${lines.at(-1)!.length + 1}: ${match[1]}: コメントを消し、コードを直す`);
      count++;
    }
  }
  return count;
}

try {
  // Ask Oxlint for its file list only. A directive cannot turn off this check.
  const list = execFileSync(process.execPath, ["node_modules/oxlint/bin/oxlint", "--debug=files"], { encoding: "utf8" });
  const files = list.split(/\r?\n/).filter(Boolean);
  if (!files.length) throw new Error("コメントを検査するファイルがありません。");
  let count = 0;
  for (const file of files) count += checkFile(file);
  console.log(`コメントの検査: ${files.length} ファイル、違反 ${count} 件`);
  if (count) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
