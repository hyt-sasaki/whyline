import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readlinkSync } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, sep } from "node:path";
import { deny, notifyBeforeTool, readHook } from "../external/agent-hook.ts";
import { disableLazyFetch, git, nulList, requireBase } from "../external/git.ts";
import { basePolicy } from "../external/opa.ts";
import { ledgerFiles } from "./ledger-files.ts";
import {
  PATH_TABLE, type Side, committedChanges, isPendingMarker, readPrefixesAsync, sideClassifier,
} from "./paths.ts";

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

async function guardCommand(cwd: string, command: string) {
  let base: string | undefined;
  try {
    base = requireBase();
    const files = nulList(git("ls-tree", "-rz", base, "--", "policy/"));
    if (!files.some((file) => file.endsWith(".rego"))) return;
    const [denials, { shellInput }] = await Promise.all([basePolicy(base), import("../external/shell.ts")]);
    const input = shellInput(command, cwd);
    if (!input.commands.length && input.problems.length) throw new Error(input.problems.join("\n"));
    return denials(input).join("\n");
  } catch (error) {
    if (!base && !existsSync("policy")) return;
    const reason = error instanceof Error ? error.message : String(error);
    console.log(notifyBeforeTool(`コマンドの決まりを評価できないため、このコマンドは止めません。\n${reason}`));
  }
}

async function guard() {
  const { cwd, edits, command } = readHook();
  if (command !== undefined) return guardCommand(cwd, command);
  // Only check can decide which rows changed. Resolve aliases before excluding the table.
  const targets = edits.map(({ path, deletion }) => ({ path: localPath(cwd, path), deletion }))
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
    disableLazyFetch();
    const reason = await guard();
    if (reason) console.log(deny(reason));
  } catch (error) {
    console.error("whyline guard:", error instanceof Error ? error.message : error);
    process.exitCode = 1; // Exit 2 would block the edit needed to fix the ledger.
  }
}

if (import.meta.main) await runGuard();
