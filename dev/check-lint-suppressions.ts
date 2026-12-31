import { existsSync, readFileSync } from "node:fs";
import { baseCommit } from "./external/check-base.ts";
import { git } from "./external/git.ts";

const file = "oxlint-suppressions.json";

function total(source: string): number {
  const files: Record<string, Record<string, { count: number }>> = JSON.parse(source);
  let sum = 0;
  for (const rules of Object.values(files)) {
    for (const { count } of Object.values(rules)) {
      if (!Number.isSafeInteger(count) || count < 0) throw new Error("count には 0 以上の整数を指定してください。");
      sum += count;
    }
  }
  return sum;
}

// #401・#403 件数は実行環境によらない。手元の mise run check と CI の mise run check:ci のたびに、
// 比較元のコミットと作業中の一覧で全規則の合計を比べる。移動は許し、増えたら検査を止める。
// 直接 import する代わりに dev/github/ に用途の名前の関数を足して使う。
// 0 件になったら一覧とこの検査を削除し、Oxlint の規則だけを残す。
function check(): void {
  const cwd = process.cwd();
  const base = baseCommit(cwd);
  if (!git(cwd, "ls-tree", base, "--", file)) return;
  const before = total(git(cwd, "show", `${base}:${file}`));
  const current = existsSync(file) ? total(readFileSync(file, "utf8")) : 0;
  if (current <= before) return;

  console.error(`${file}: 例外が ${before} 件から ${current} 件に増えました。` +
    "--suppress-all は使わず、増やした例外を戻してください。dev/github/ に用途の名前の関数を足し、それを import してください。");
  process.exitCode = 1;
}

try {
  check();
} catch (error) {
  console.error(`${file} の件数を比較できません: ` + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
