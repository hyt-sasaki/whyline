import { execFileSync, spawnSync } from "node:child_process";
import { dirname } from "node:path";

// mise は HOME の下でツールと信頼の記録を探す。HOME を変えて動かすコピーに、手元に入れたツールを使わせ、そのコピーだけを信頼させる。
// MISE_DATA_DIR ごと渡すと、テストの中の mise が手元の shims に書き込む。
export function localMise(cwd: string) {
  // 答えは「入れた場所/ツール/バージョン」。
  const cue = execFileSync("mise", ["where", "cue"], { cwd: import.meta.dirname, encoding: "utf8" }).trim();
  return { MISE_DATA_DIR: undefined, MISE_INSTALLS_DIR: dirname(dirname(cue)), MISE_TRUSTED_CONFIG_PATHS: cwd };
}

/** 1 つのタスクだけを動かすコマンド。depends のタスクは動かさない。 */
export const taskCommand = (task: string) => ["mise", "run", "--skip-deps", task];

/** origin/main の一時的な作業ツリーを用意して、タスクを 1 つ動かし、標準出力を返す。 */
export function runAtMain(task: string) {
  const { error, status, stdout } = spawnSync("mise", ["run", "--at", "origin/main", "--at-setup", "mise run setup >&2", task], {
    encoding: "utf8", stdio: ["ignore", "pipe", 2],
  });
  if (error) throw error;
  if (status !== 0) throw new Error(`mise run ${task} が終了コード ${status} で終わりました`);
  return stdout;
}
