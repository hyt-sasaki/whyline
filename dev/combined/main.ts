import { snapshot } from "../github/combined.ts";
import { combine } from "./check.ts";

const usage = `使い方: mise run combined
同じリポジトリでマージを待つ PR を、先に入れる PR、番号の順で main に重ねます。
setup と check は使い捨ての作業コピーで動きます。OS は共有するので、秘密や書き込み権限のない環境で実行してください。
mise run の --report-file が必要です。標準出力の JSON には対象と順序（ordered）、対象外（skipped）、
先行 PR 待ち（waiting）、試した組（trials）、絞った組（groups）と残り（remaining）が出ます。
groups の required は前提、excluded は一緒に外した PR、deferred はその後続です。
同じ検査名の失敗を追います。同じ原因か、別の順でも再現するか、ほかにも組があるかは分かりません。
main でも落ちる検査（baseline）があれば、残りを合格とは判定しません。
進捗と個々の検査の出力は標準エラーです。
終了 0 は成功または対象なし、1 は失敗か競合、2 は検査不能または main も失敗です。`;

function command(args: string[]) {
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
    command(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}
