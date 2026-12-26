import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, sep } from "node:path";
import { committedChanges, git, isPendingMarker, ledgerFiles, nulList, requireBase, sideClassifier } from "./paths.js";

/** @typedef {{path: string, deletion?: boolean}} Edit */
/** @typedef {{cwd: string, hook_event_name: string, tool_name: string, tool_input: Record<string, string>}} Hook */

/** @param {Hook} call @returns {Edit[]} */
function edits({ hook_event_name, tool_name, tool_input }) {
  if (!hook_event_name || !tool_name) throw new Error("missing hook event or tool name");
  if (hook_event_name !== "PreToolUse") return [];
  if (tool_name === "Edit" || tool_name === "Write") return [{ path: tool_input.file_path }];
  if (tool_name === "NotebookEdit") return [{ path: tool_input.notebook_path }];
  if (tool_name !== "apply_patch") return [];

  const lines = tool_input.command.trim().split(/\r?\n/);
  /** @type {Edit[]} */
  const targets = [];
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

// Resolve each link before the next "..", including links to files that do not exist yet.
/** @param {string} cwd @param {string} path @returns {string | undefined} */
function localPath(cwd, path, links = 0) {
  if (!path || !isAbsolute(cwd)) throw new Error("missing path or cwd");
  const root = process.cwd();
  const absolute = isAbsolute(path) ? path : cwd + sep + path;
  let current = parse(absolute).root;
  const parts = absolute.slice(current.length).split(sep);
  for (const [i, part] of parts.entries()) {
    current = join(current, part);
    if (!current.startsWith(root + sep)) continue;
    if (!lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) continue;
    if (links >= 40) throw new Error(`too many symbolic links: ${path}`);
    return localPath(dirname(current), [readlinkSync(current), ...parts.slice(i + 1)].join(sep), links + 1);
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

/** @param {Hook} call */
function guard(call) {
  const targets = edits(call).map(({ path, deletion }) => ({ path: localPath(call.cwd, path), deletion }));
  if (!targets.some(({ path }) => path)) return;

  const files = ledgerFiles(join(process.cwd(), "ledger"), join(import.meta.dirname, "../../ledger/schema.cue"));
  const sideOf = sideClassifier(files);
  /** @type {Record<import("./paths.js").Side, string[]>} */
  const proposed = { check: [], impl: [] };
  for (const { path, deletion } of targets) {
    if (!path) continue;
    const side = sideOf(path);
    if (side && !(deletion && isPendingMarker(path))) proposed[side].push(path);
  }
  const { check, impl } = proposed;
  if (!check.length && !impl.length) return;
  const touched = new Set(branchPaths().map(sideOf));
  if (touched.has("check") && touched.has("impl")) return; // Leave both sides open for repairs.
  if (check.length && impl.length) return `検査側（${check.join("、")}）と実装側（${impl.join("、")}）の編集を別の PR に分けてください。`;
  if (check.length && touched.has("impl")) return `実装側に変更があるため、検査側の ${check.join("、")} は別の PR で編集してください。`;
  if (impl.length && touched.has("check")) return `検査側に変更があるため、実装側の ${impl.join("、")} は別の PR で編集してください。`;
}

export function runGuard() {
  try {
    if (process.argv.length !== 2) throw new Error("Usage: whyline guard");
    process.env.GIT_NO_LAZY_FETCH = "1"; // A partial clone must stay offline too.
    const reason = guard(JSON.parse(readFileSync(0, "utf8")));
    if (reason) console.log(JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
    }));
  } catch (error) {
    console.error("whyline guard:", error instanceof Error ? error.message : error);
    process.exitCode = 1; // Exit 2 would block the edit needed to fix the ledger.
  }
}

if (import.meta.main) runGuard();
