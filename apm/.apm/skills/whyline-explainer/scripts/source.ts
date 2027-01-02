import { extname } from "node:path";
import { parseSync } from "oxc-parser";

/** 構文を読む。読めないファイルは、空として扱わずに止める。 */
export function parseScript(path: string, source: string) {
  // .js にも JSX を書くリポジトリがある。
  const { program, errors, comments } = parseSync(path, source, [".js", ".mjs", ".cjs"].includes(extname(path)) ? { lang: "jsx" } : {});
  if (errors.length) throw new Error(`${path} の構文を読めません: ${errors[0].message}`);
  return { program, comments };
}
