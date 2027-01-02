import { spawnSync } from "node:child_process";

/** そのフォルダーの whyline が、引数なしで出す使い方の文。ソースの書き方には頼らない。「whyline check [--base <ref>]」のように 1 コマンドずつ返す。 */
export function whylineUsage(cwd: string): string[] {
  const { stderr, status, error } = spawnSync(process.execPath, ["src/main.ts"], { cwd, encoding: "utf8", timeout: 15_000 });
  const usage = /Usage: (whyline .+)/.exec(stderr)?.[1];
  if (error || status !== 2 || !usage) throw new Error(`whyline の使い方を読めません: ${error?.message ?? stderr}`);
  return usage.split(" | ");
}
