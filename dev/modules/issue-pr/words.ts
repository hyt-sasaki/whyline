import { readFileSync } from "node:fs";
import { join } from "node:path";

export type WordRule = { pattern: RegExp; advice: string; literal: boolean };

// Read only local lists. A PR's title and body are data, never patterns.
export function readWordRules(directory = ".yomiyasu-words", read = (file: string) => readFileSync(file, "utf8")) {
  const rules: WordRule[] = [];
  const warnings: string[] = [];
  for (const name of ["flag.txt", "flag-patterns.txt"]) {
    const file = join(directory, name);
    let source: string;
    try {
      source = read(file);
    } catch {
      warnings.push(`${file} を読み取れません。ファイルを確認してください。`);
      continue;
    }
    const literal = name === "flag.txt";
    for (const [i, line] of source.split(/\r\n?|\n/).entries()) {
      if (!line.trim() || line.trimStart().startsWith("#")) continue;
      const [left, right, extra] = line.split("\t");
      if (!left.trim() || !right?.trim() || extra !== undefined) {
        warnings.push(`${file}:${i + 1}: 2 つの項目をタブ 1 つで区切ってください。`);
        continue;
      }
      try {
        const pattern = new RegExp(literal ? RegExp.escape(left) : right, "gu");
        rules.push({ pattern, advice: literal ? right : left, literal });
      } catch {
        warnings.push(`${file}:${i + 1}: 正規表現を確認してください。`);
      }
    }
  }
  return { rules, warnings };
}
