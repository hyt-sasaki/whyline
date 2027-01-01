import { existsSync } from "node:fs";
import { resolve, sep } from "node:path";
import { deny, parseHook, readPreToolUse } from "../../src/external/agent-hook.ts";
import { physicalPath } from "../../src/external/symlinks.ts";
import { currentBranch, gitOutput, hasCommitsOutside, rebaseFolders, upstreamRef } from "../external/git.ts";

/** 着手の時刻をいま GitHub に残せるのに残っていなければ、残し方を返す。手元の Git だけを読み、通信しない。 */
export function startReminder(root: string, paths: string[], env: NodeJS.ProcessEnv) {
  const options = { cwd: root, env, stdio: "pipe", timeout: 3_000 } as const;
  if (!paths.some(path => path.startsWith(root + sep))) return;
  if (!gitOutput(["remote"], options).split("\n").includes("origin")) return;

  const branch = currentBranch(options);
  if (!branch) {
    if (rebaseFolders(options).some(path => existsSync(resolve(root, path)))) return;
    // レビューで PR の先頭を開いたときは止めない。
    if (hasCommitsOutside(["refs/remotes/origin/main"], options)) return;
  }
  if (!branch || branch === "main") {
    return `${branch || "ブランチ名のない状態"} で編集を始めると、着手の時刻が GitHub に残りません。` +
      "先に `mise run start -- <Issue の番号>` で作業用のブランチを作ってください。";
  }
  // refs/remotes/origin/<名前> は、GitHub にないブランチでも手元に作られていることがある。追跡先で判定する。
  if (upstreamRef(branch, options) === "refs/remotes/origin/" + branch) return;
  // 手元だけのコミットがあれば、着手の時刻はもう残せない。
  if (hasCommitsOutside(["--remotes=origin"], options)) return;
  return `${branch} の着手の時刻が、まだ GitHub に残っていません。` +
    "先に `mise run start` を引数なしで実行してください。未コミットの変更はそのまま残ります。";
}

if (import.meta.main) {
  try {
    const { cwd, edits = [] } = parseHook(readPreToolUse());
    const root = process.cwd();
    const reason = startReminder(root, edits.map(({ path }) => physicalPath(cwd, path)), process.env);
    if (reason) console.log(deny(reason));
  } catch (error) {
    // 終了 1 は編集を止めない。時間を測るための仕組みなので、判定できないときは通す。
    console.error("着手の記録を確認できません:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
