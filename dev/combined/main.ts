import { readFileSync } from "node:fs";
import { snapshot } from "../github/combined.ts";
import { combine } from "./check.ts";

const usage = `使い方: mise run combined [ファイル]
引数がなければ、同じリポジトリでマージを待つ PR を GitHub から選びます。
ファイルを渡すと GitHub での選定を省き、次の形の JSON にある PR を検査します。
{"main":"<コミット>","pulls":[{"number":253,"head":"<コミット>","before":[]}]}
コミットは小文字の 16 進数 40 桁です。fork の PR を除くのはファイルを渡す側の責任です。
before は先に入れる PR の番号の配列です。空でも、対象の別の PR が head に含まれていれば、その番号を補います。
浅い clone や指定のコミットが手元にない場合は、GitHub から履歴を取得します。
先に入れる PR を優先し、同時に入れられる PR は番号順で main に重ねます。
setup と check は使い捨ての作業コピーで動きます。OS は共有するので、秘密や書き込み権限のない環境で実行してください。
mise run の --report-file が必要です。標準出力の JSON には対象と順序（ordered）、対象外（skipped）、
先行 PR 待ち（waiting）、試した組（trials）、絞った組（groups）と残り（remaining）が出ます。
groups の required は前提、excluded は一緒に外した PR、deferred はその後続です。
落ちた検査だけを同じ作業コピーでもう 1 度動かし、通れば trials の unstable に、再び落ちれば failed に名前を残します。
失敗の原因を絞るときは対象の検査だけを動かし、trials の task に名前を記録します。
残った組と main の確認ではすべての検査を動かし、task は付けません。
同じ検査名の失敗を追います。同じ原因か、別の順でも再現するか、ほかにも組があるかは分かりません。
main でも落ちる検査（baseline）があれば、残りを合格とは判定しません。
進捗と個々の検査の出力は標準エラーです。
終了 0 は成功または対象なし、1 は失敗か競合、2 は入力不正、検査不能または main も失敗です。`;

function fromFile(path: string) {
  const text = readFileSync(path, "utf8");
  try {
    const { main, pulls }: Pick<ReturnType<typeof snapshot>, "main" | "pulls"> = JSON.parse(text);
    return { main, pulls, skipped: [] };
  } catch {
    throw new Error("main と pulls を含む JSON ファイルを指定してください。");
  }
}

export function run(file?: string) {
  const start = Date.now();
  const { main, pulls, skipped } = file === undefined ? snapshot() : fromFile(file);
  return { ...combine(main, pulls), skipped, elapsedMs: Date.now() - start };
}

function command(args: string[]) {
  if (args.length === 1 && args[0] === "--help") return console.log(usage);
  if (args.length > 1) throw new Error(usage);
  const result = run(args[0]);
  console.log(JSON.stringify(result, null, 2));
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
