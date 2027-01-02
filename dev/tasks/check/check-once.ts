import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { baseCommit } from "../../modules/external/check-base.ts";
import { git } from "../../modules/external/git.ts";

// 同じコミットの検査を、手元と push の前で 2 回動かさない。mise.toml の check が skip_if と run から使う。
const record = ".cache/checked-commit";

// 検査するコミットと比較元。個人の設定にかかわらず、追跡していないファイルも見る。コミットしていない変更があると、結果をコミットに結びつけられないので空にする。
function target(cwd: string): string {
  return git(cwd, "status", "--porcelain", "--untracked-files=normal") ? "" : `${git(cwd, "rev-parse", "HEAD")} ${baseCommit(cwd)}\n`;
}

export function passed(cwd: string): boolean {
  try {
    return target(cwd) === readFileSync(join(cwd, record), "utf8");
  } catch {
    return false;
  }
}

function runAll(cwd: string): number {
  const { status, error } = spawnSync("mise", ["run", "all-checks"], { cwd, stdio: "inherit" });
  if (error) throw error;
  return status ?? 1;
}

export function check(cwd: string, run = runAll): number {
  const before = target(cwd);
  if (!before) console.error("コミットしていない変更があるので、push の前にもう一度検査します。検査を 1 回で済ませるには、先にコミットしてください。");
  // 通ったコミットをやり直して落ちたとき、前の記録で省かないように、先に消す。
  const file = join(cwd, record);
  rmSync(file, { force: true });
  const status = run(cwd);
  if (status === 0 && before && target(cwd) === before) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, before);
  }
  return status;
}

if (import.meta.main) {
  const cwd = process.cwd();
  process.exitCode = process.argv[2] === "--passed" ? Number(!passed(cwd)) : check(cwd);
}
