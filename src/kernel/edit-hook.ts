import { relative, sep } from "node:path";
import { parseHook, type readPreToolUse, workingFolder } from "../external/agent-hook.ts";
import { physicalPath } from "../external/symlinks.ts";

export { deny, readPreToolUse } from "../external/agent-hook.ts";

/** フックの入力を読む。編集するファイルは、リンクをたどった先がいまのフォルダーの中にあるものだけを、そこから見たパスで返す。 */
export function hookTargets(call: ReturnType<typeof readPreToolUse>) {
  const { cwd, edits = [], command } = parseHook(call);
  const root = process.cwd() + sep;
  const inside = edits.map(({ path, deletion }) => ({ path: physicalPath(workingFolder(cwd), path), deletion }))
    .filter(({ path }) => path.startsWith(root))
    .map(({ path, deletion }) => ({ path: relative(root, path).split(sep).join("/"), deletion }));
  return { cwd, command, edits: inside };
}
