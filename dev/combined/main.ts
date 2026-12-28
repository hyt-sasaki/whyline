import { snapshot } from "../github/combined.ts";
import { combine } from "./check.ts";

const usage = `使い方: mise run combined
同じリポジトリでマージを待つ PR を、先に入れる PR、番号の順で main に重ねます。
setup と check は使い捨ての作業コピーで動きます。秘密や書き込み権限のない環境で実行してください。
標準出力は JSON、進捗と個々の検査の出力は標準エラーです。
終了 0 は成功または対象なし、1 は失敗か競合、2 は検査不能または main も失敗です。`;

function main(args: string[]) {
  if (args.length === 1 && args[0] === "--help") return console.log(usage);
  if (args.length) throw new Error(usage);
  const start = Date.now();
  const { main, pulls, skipped } = snapshot();
  const result = combine(main, pulls);
  console.log(JSON.stringify({ ...result, skipped, elapsedMs: Date.now() - start }, null, 2));
  if (result.status === "failed") process.exitCode = 1;
  if (result.status === "inconclusive") process.exitCode = 2;
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}
