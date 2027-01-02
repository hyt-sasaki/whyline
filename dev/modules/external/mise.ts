import { execFileSync, spawnSync, type StdioOptions } from "node:child_process";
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

/** origin/main の一時的な作業ツリーを作り、setup で準備してから mise run を動かす。args はタスクの名前と、mise run に渡すほかの引数。 */
export function runAtMain(setup: string, args: string[], { env, stdio }: { env?: NodeJS.ProcessEnv; stdio: StdioOptions }) {
  const result = spawnSync("mise", ["run", "--at", "origin/main", "--at-setup", setup, ...args], { env, stdio, encoding: "utf8" });
  if (result.error) throw result.error;
  return result;
}
