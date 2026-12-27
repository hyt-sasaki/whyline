import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, sep } from "node:path";
import { ledgerFiles } from "./ledger-files.ts";
import {
  PATH_TABLE, type Side, committedChanges, git, isPendingMarker, nulList, readPrefixesAsync, requireBase, sideClassifier,
} from "./paths.ts";

type Edit = { path: string; deletion?: boolean };
type Hook = { cwd: string; hook_event_name: string; tool_name: string; tool_input: Record<string, string> };

function edits({ hook_event_name, tool_name, tool_input }: Hook): Edit[] {
  if (!hook_event_name || !tool_name) throw new Error("missing hook event or tool name");
  if (hook_event_name !== "PreToolUse") return [];
  if (tool_name === "Edit" || tool_name === "Write") return [{ path: tool_input.file_path }];
  if (tool_name === "NotebookEdit") return [{ path: tool_input.notebook_path }];
  if (tool_name !== "apply_patch") return [];

  const lines = tool_input.command.trim().split(/\r?\n/);
  const targets: Edit[] = [];
  if (lines[0].trimEnd() !== "*** Begin Patch" || lines.at(-1)?.trimStart() !== "*** End Patch") throw new Error("invalid patch");
  let update = false;
  for (const [i, line] of lines.entries()) {
    // Codex trims headers, but a leading space inside an update marks context, just like + and - mark edits.
    const header = /^\*\*\* (Add|Delete|Update) File: (.+)$/.exec(update ? line.trimEnd() : line.trim());
    if (!header) continue;
    targets.push({ path: header[2], deletion: header[1] === "Delete" });
    update = header[1] === "Update";
    if (update) {
      const move = /^\*\*\* Move to: (.+)$/.exec(lines[i + 1].trimEnd());
      if (move) targets.push({ path: move[1] });
    }
  }
  if (!targets.length) throw new Error("patch has no file paths");
  return targets;
}

function linkTarget(root: string, path: string): string | undefined {
  // Git gives us the physical root. Its ancestors cannot be links.
  if (path === sep || path === root || root.startsWith(path + sep)) return;
  if (path.startsWith(root + sep)) {
    return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ? readlinkSync(path) : undefined;
  }
  // An alias of the repository (or an ancestor such as /tmp) is outside Node's read grant.
  // Ask only for the link text. The absolute path is a single argument, never shell input.
  const link = spawnSync("readlink", [path], { encoding: "utf8" });
  if (link.error) throw link.error;
  if (link.status === 0) return link.stdout.replace(/\n$/, "");
  if (link.status !== 1) throw new Error(link.stderr.trim() || "readlink failed");
}

// Resolve each link before the next "..", including links to files that do not exist yet.
function localPath(cwd: string, path: string, links = 0): string | undefined {
  if (!path || !isAbsolute(cwd)) throw new Error("missing path or cwd");
  const root = process.cwd();
  const absolute = isAbsolute(path) ? path : cwd + sep + path;
  let current = parse(absolute).root;
  const parts = absolute.slice(current.length).split(sep);
  for (const [i, part] of parts.entries()) {
    current = join(current, part);
    const target = linkTarget(root, current);
    if (!target) continue;
    if (links >= 40) throw new Error(`too many symbolic links: ${path}`);
    return localPath(dirname(current), [target, ...parts.slice(i + 1)].join(sep), links + 1);
  }
  if (current.startsWith(root + sep)) return relative(root, current).split(sep).join("/");
}

function branchPaths() {
  const { paths } = committedChanges(requireBase());
  // Keep committed work even when an unstaged edit reverts it. Do not refresh the index on every hook.
  const entries = git("--no-optional-locks", "status", "--porcelain=v1", "--no-renames", "--ignore-submodules=none", "-uall", "-z");
  for (const entry of nulList(entries)) {
    const path = entry.slice(3);
    const status = entry.slice(0, 2);
    if ((status === " D" || status === "D ") && isPendingMarker(path, "HEAD")) continue;
    paths.push(path);
  }
  return paths;
}

async function guard(call: Hook) {
  // Only check can decide which rows changed. Resolve aliases before excluding the table.
  const targets = edits(call).map(({ path, deletion }) => ({ path: localPath(call.cwd, path), deletion }))
    .filter(({ path }) => path && path !== PATH_TABLE);
  if (!targets.length) return;

  const files = ledgerFiles(join(process.cwd(), "ledger"), join(import.meta.dirname, "../../ledger/schema.cue"));
  // Start CUE before Git. A missing base only matters for a classified edit.
  const [classes, branch] = await Promise.allSettled([readPrefixesAsync(files), Promise.try(branchPaths)]);
  if (classes.status === "rejected") throw classes.reason;
  const sideOf = sideClassifier(classes.value);
  const proposed: Record<Side, string[]> = { check: [], impl: [] };
  for (const { path, deletion } of targets) {
    if (!path) continue;
    const side = sideOf(path);
    if (side && !(deletion && isPendingMarker(path))) proposed[side].push(path);
  }
  const { check, impl } = proposed;
  if (!check.length && !impl.length) return;
  if (branch.status === "rejected") throw branch.reason;
  const touched = new Set(branch.value.filter((path) => path !== PATH_TABLE).map(sideOf));
  if (touched.has("check") && touched.has("impl")) return; // Leave both sides open for repairs.
  if (check.length && impl.length) return `検査側（${check.join("、")}）と実装側（${impl.join("、")}）は、別々に main に入れてください。`;
  if (check.length && touched.has("impl")) return `実装側に変更があるため、検査側の ${check.join("、")} は別の回に main に入れてください。`;
  if (impl.length && touched.has("check")) return `検査側に変更があるため、実装側の ${impl.join("、")} は別の回に main に入れてください。`;
}

export async function runGuard() {
  try {
    if (process.argv.length !== 2) throw new Error("Usage: whyline guard");
    process.env.GIT_NO_LAZY_FETCH = "1"; // A partial clone must stay offline too.
    const reason = await guard(JSON.parse(readFileSync(0, "utf8")));
    if (reason) console.log(JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
    }));
  } catch (error) {
    console.error("whyline guard:", error instanceof Error ? error.message : error);
    process.exitCode = 1; // Exit 2 would block the edit needed to fix the ledger.
  }
}

if (import.meta.main) await runGuard();
