import { relative, resolve, sep } from "node:path";
import { LATE, parseHook, type readPreToolUse, runHook } from "../external/agent-hook.ts";
import { currentFolder, leaveHookRepository, nestedRepository, worktrees } from "../external/git.ts";
import { physicalPath } from "../external/symlinks.ts";
import { CANNOT_EVALUATE_PREFIX } from "./evaluability.ts";
import { kitWithDependencies, nodePermissions } from "./permissions.ts";

export { deny, readPreToolUse } from "../external/agent-hook.ts";

type Call = ReturnType<typeof readPreToolUse>;

/**
 * フックの入力を読む。編集するファイルは、リンクをたどった先がいまのフォルダーの中にあるものだけを、そこから見たパスで返す。
 * 同じリポジトリのほかの worktree を編集するときは、その場所を elsewhere に返す。
 */
export function hookTargets(call: Call) {
  const { cwd, edits = [], command } = parseHook(call);
  const project = process.cwd();
  const within = (folder: string, path: string) => path.startsWith(folder + sep);
  const paths = edits.map(({ from, path, deletion }) => ({ path: physicalPath(from, path), deletion }));
  // A worktree can also be inside the project. Ask Git only when a path can belong to another one.
  const mayBeElsewhere = (path: string) => !within(project, path) || nestedRepository(project, path);
  const roots = paths.some(({ path }) => mayBeElsewhere(path)) ? worktrees().sort((a, b) => b.length - a.length) : [];
  const ownerOf = (path: string) => roots.find((root) => within(root, path));
  const own = ownerOf(project + sep);
  const here: { path: string; deletion?: boolean }[] = [];
  const elsewhere = new Set<string>();
  for (const { path, deletion } of paths) {
    const owner = ownerOf(path);
    if (owner && owner !== own) elsewhere.add(owner);
    else if (within(project, path)) here.push({ path: relative(project, path).split(sep).join("/"), deletion });
  }
  return { cwd, command, edits: here, elsewhere: [...elsewhere] };
}

/**
 * 編集のあとのフックが、いまのフォルダーと別の worktree の検査を待つ長さ（ミリ秒）。
 * フックの設定の timeout（2 秒）を過ぎると、エージェントは黙ってフックを止める。その前に打ち切り、理由を知らせる。
 */
export const FEEDBACK_MS = 1_800;

/** 動かすフォルダーだけを見るように、フックを動かし直すときの引数。 */
export const ONLY_HERE = "--only-here";

/**
 * いまのフォルダーの検査も、別のプロセスで動かす。git などを待つ間は時間を計れず、自分では打ち切れないため。
 * フックの入力は要らないので渡さない。
 */
export async function runHere(script: string, limit: string, timeout: number) {
  try {
    return await runHook(process.cwd(), [...process.execArgv, script, ONLY_HERE, limit], {}, { timeout });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(reason === LATE ? `いまのフォルダーで判定できません。\n${LATE}` : reason.replace(CANNOT_EVALUATE_PREFIX + " ", ""), { cause: error });
  }
}

/**
 * 別の worktree で、同じフックを動かし直す。Node の読み取りの許可は途中で広げられないので、別のプロセスにする。
 * 返す at は、答えの前に付けて、どの worktree のことかを伝える。
 */
export async function runInWorktree(root: string, script: string, call: Call, { args = [], timeout }: { args?: string[]; timeout?: number } = {}) {
  const project = resolve(root, currentFolder());
  leaveHookRepository();
  const flags = nodePermissions("guard", [project, kitWithDependencies]);
  // The compile cache can be outside these permissions.
  const env = { ...process.env, NODE_COMPILE_CACHE: undefined };
  try {
    return { at: `別の worktree（${project}）の編集：`, stdout: await runHook(project, [...flags, script, ONLY_HERE, ...args], call, { timeout, env }) };
  } catch (error) {
    throw new Error(`別の worktree（${project}）で判定できません。\n${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
