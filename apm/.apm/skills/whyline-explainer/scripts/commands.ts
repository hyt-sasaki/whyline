import { readFile } from "node:fs/promises";
import { check } from "./check.ts";

/** コマンドを動かし、終了コードを返す。0 は見つからない、1 は違反。評価できなければ投げ、呼び出す側が 2 にする。 */
export async function run([command, file, ...rest]: string[]): Promise<number> {
  if (command !== "check" || !file || rest.length) throw new Error("使い方: node explainer.ts check <ファイル>");
  const { violations, ...found } = await check(await readFile(file, "utf8"));
  for (const violation of violations) console.log(`${file}: ${violation}`);
  console.log(JSON.stringify({ violations: violations.length, ...found }));
  return violations.length ? 1 : 0;
}
