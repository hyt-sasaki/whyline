import { existsSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { CannotEvaluate } from "../external/cannot-evaluate.ts";

// Use the same two directories and schema for a working tree and for committed regular files.
export function ledgerFiles(dir: string, schema = join(dir, "schema.cue"), tracked?: ReadonlySet<string>): string[] {
  const cueIn = (d: string) => {
    const files = tracked ? [...tracked].filter((file) => posix.dirname(file) === d)
      : readdirSync(d).map((name) => join(d, name));
    return files.filter((file) => file.endsWith(".cue")).sort();
  };
  const pending = tracked ? posix.join(dir, "pending") : join(dir, "pending");
  let files: string[];
  try {
    files = cueIn(dir);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new CannotEvaluate("ledger/ が見つかりません。", "定義ファイルのあるリポジトリの最上位で実行してください。whyline をこれから使い始めるなら、whyline init を実行してください。");
    }
    throw error;
  }
  if (tracked || existsSync(pending)) files.push(...cueIn(pending));
  return files.includes(schema) ? files : [schema, ...files];
}
