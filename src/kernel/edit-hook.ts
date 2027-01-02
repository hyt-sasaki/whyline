import { relative, sep } from "node:path";
import { parseHook, type readPreToolUse, workingFolder } from "../external/agent-hook.ts";
import { nestedRepository, worktrees } from "../external/git.ts";
import { physicalPath } from "../external/symlinks.ts";

export { deny, readPreToolUse } from "../external/agent-hook.ts";

/**
 * フックの入力を読む。編集するファイルは、リンクをたどった先がいまのフォルダーの中にあるものだけを、そこから見たパスで返す。
 * 同じリポジトリのほかの worktree を編集するときは、その場所を elsewhere に返す。
 */
export function hookTargets(call: ReturnType<typeof readPreToolUse>) {
  const { cwd, edits = [], command } = parseHook(call);
  const project = process.cwd();
  const within = (folder: string, path: string) => path.startsWith(folder + sep);
  const paths = edits.map(({ path, deletion }) => ({ path: physicalPath(workingFolder(cwd), path), deletion }));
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
