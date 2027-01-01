import { existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { deny, notifyBeforeTool, parseHook, readPreToolUse } from "../external/agent-hook.ts";
import { disableLazyFetch, git, nulList, requireBase } from "../external/git.ts";
import { basePolicy } from "../external/opa.ts";
import { physicalPath } from "../external/symlinks.ts";
import { ledgerFiles } from "./ledger-files.ts";
import {
  PATH_TABLE, type Side, committedChanges, isPendingMarker, readPrefixesAsync, sideClassifier,
} from "./paths.ts";

function localPath(cwd: string, path: string): string | undefined {
  const root = process.cwd();
  const current = physicalPath(cwd, path);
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
    console.log(notifyBeforeTool(`コマンドのルール（policy/）を評価できないため、このコマンドは止めません。\n${reason}`));
  }
}

async function guard({ cwd, edits, command }: ReturnType<typeof parseHook>) {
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
  let call;
  try {
    if (process.argv.length !== 2) throw new Error("Usage: whyline guard");
    disableLazyFetch();
    call = readPreToolUse();
  } catch (error) {
    console.error("whyline guard:", error instanceof Error ? error.message : error);
    process.exitCode = 1; // Exit 2 would block the edit needed to fix the ledger.
    return;
  }

  try {
    const reason = await guard(parseHook(call));
    if (reason) console.log(deny(reason));
  } catch (error) {
    // Prefer the diagnostic over the full command line listing every ledger file.
    const diagnostic = error instanceof Error && "stderr" in error && typeof error.stderr === "string" ? error.stderr.trim() : "";
    const reason = diagnostic || (error instanceof Error ? error.message : String(error));
    console.log(notifyBeforeTool(`whyline guard で判定できなかったため、この操作は止めません。\n${reason}`));
  }
}

if (import.meta.main) await runGuard();
