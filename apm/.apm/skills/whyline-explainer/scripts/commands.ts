import { readFile } from "node:fs/promises";
import { check } from "./check.ts";
import { deps } from "./deps.ts";
import { map } from "./map.ts";

const usage = `使い方:
  node explainer.ts check <ファイル> [--deps <変更前> <変更後>] [--in <場所>]
  node explainer.ts deps <変更前> <変更後> [--in <場所>]
  node explainer.ts map <変更前> <変更後> [--tests <場所,…>] [--checks <場所,…>]`;

/** オプションを、後ろに続く値の数で取り出す。残りが、名前の付かない引数になる。 */
function parse(args: string[], counts: Record<string, number>): { options: Record<string, string[] | undefined>; rest: string[] } {
  const options: Record<string, string[]> = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith("--")) {
      rest.push(args[i]);
      continue;
    }
    const count = Object.hasOwn(counts, args[i]) && !Object.hasOwn(options, args[i]) ? counts[args[i]] : 0;
    const values = args.slice(i + 1, i + 1 + count);
    if (!count || values.length !== count || values.some(value => value.startsWith("--"))) throw new Error(usage);
    options[args[i]] = values;
    i += count;
  }
  return { options, rest };
}

/** コマンドを動かし、終了コードを返す。0 は見つからない、1 は違反、2 は評価できない所がある。まったく評価できなければ投げ、呼び出す側が 2 にする。 */
export async function run([command, ...args]: string[]): Promise<number> {
  if (command === "deps") {
    const { options, rest: [before, after, ...extra] } = parse(args, { "--in": 1 });
    if (!before || !after || extra.length) throw new Error(usage);
    console.log(JSON.stringify(deps(before, after, options["--in"]?.[0])));
    return 0;
  }
  if (command === "map") {
    const { options, rest: [before, after, ...extra] } = parse(args, { "--tests": 1, "--checks": 1 });
    if (!before || !after || extra.length) throw new Error(usage);
    const places = (name: string) => options[name]?.[0].split(",").filter(Boolean);
    const frame = map(before, after, places("--tests"), places("--checks"));
    console.log(JSON.stringify(frame));
    return frame.unread.length ? 2 : 0;
  }
  const { options, rest: [file, ...extra] } = parse(args, { "--deps": 2, "--in": 1 });
  const { "--deps": range, "--in": place } = options;
  if (command !== "check" || !file || extra.length || (place && !range)) throw new Error(usage);
  const list = range && deps(range[0], range[1], place?.[0]);
  // 場所の書き間違いで、何とも照らし合わせずに通さない。
  if (list?.reason) throw new Error(`結合の図と照らし合わせる依存がありません。${list.reason}。JavaScript も TypeScript も使わないリポジトリでは、--deps を付けずに動かしてください`);
  const { violations, ...found } = await check(await readFile(file, "utf8"), list?.edges);
  for (const violation of violations) console.log(`${file}: ${violation}`);
  console.log(JSON.stringify({ violations: violations.length, ...found, unresolved: list?.unresolved }));
  return violations.length ? 1 : 0;
}
