import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeToolAnswer, notifyBeforeTool, workingFolder } from "../external/agent-hook.ts";
import { disableLazyFetch, filesAt, requireBase, requireMain, uncommittedChanges } from "../external/git.ts";
import { basePolicy, hasPolicy } from "../external/opa.ts";
import { ONLY_HERE, deny, hookTargets, readPreToolUse, runInWorktree } from "./edit-hook.ts";
import { ledgerFiles } from "./ledger-files.ts";
import {
  PATH_TABLE, type Side, committedChanges, isPendingMarker, readPrefixesAsync, sideClassifier,
} from "./paths.ts";

/** 止める理由（denied）か、判定できない理由（notice）。どちらもなければ、何も出力しない。 */
type Answer = { denied?: string; notice?: string };

function branchPaths() {
  const { paths } = committedChanges(requireBase());
  // Keep committed work even when an unstaged edit reverts it. Do not refresh the index on every hook.
  for (const { path, deleted } of uncommittedChanges()) {
    if (!(deleted && isPendingMarker(path, "HEAD"))) paths.push(path);
  }
  return paths;
}

async function guardCommand(folder: unknown, command: string): Promise<Answer> {
  let base: string | undefined;
  try {
    base = requireMain();
    if (!hasPolicy(filesAt(base, "policy"))) return {};
    const cwd = workingFolder(folder);
    const [denials, { shellInput }] = await Promise.all([basePolicy(base), import("../external/shell.ts")]);
    const input = shellInput(command, cwd);
    if (!input.commands.length && input.problems.length) throw new Error(input.problems.join("\n"));
    return { denied: denials(input).join("\n") };
  } catch (error) {
    if (!base && !existsSync("policy")) return {};
    const reason = error instanceof Error ? error.message : String(error);
    return { notice: `コマンドのルール（policy/）を評価できないため、このコマンドは止めません。\n${reason}` };
  }
}

async function guardEdits(edits: ReturnType<typeof hookTargets>["edits"]) {
  // Only check can decide which rows changed. Resolve aliases before excluding the table.
  const targets = edits.filter(({ path }) => path !== PATH_TABLE);
  if (!targets.length) return;

  const files = ledgerFiles(join(process.cwd(), "ledger"), join(import.meta.dirname, "../../ledger/schema.cue"));
  // Start CUE before Git. A missing base only matters for a classified edit.
  const [classes, branch] = await Promise.allSettled([readPrefixesAsync(files), Promise.try(branchPaths)]);
  if (classes.status === "rejected") throw classes.reason;
  const sideOf = sideClassifier(classes.value);
  const proposed: Record<Side, string[]> = { check: [], impl: [] };
  for (const { path, deletion } of targets) {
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

/** 別の worktree の編集を、そこの分類とブランチで判定する。 */
async function guardWorktree(root: string, call: ReturnType<typeof readPreToolUse>) {
  const { at, stdout } = await runInWorktree(root, import.meta.filename, call);
  const { denied, notice } = stdout ? beforeToolAnswer(stdout) : {};
  return { denied: denied && at + denied, notice: notice && at + notice };
}

async function answerOf(judge: () => Answer | Promise<Answer>): Promise<Answer> {
  try {
    return await judge();
  } catch (error) {
    // Prefer the diagnostic over the full command line listing every ledger file.
    const diagnostic = error instanceof Error && "stderr" in error && typeof error.stderr === "string" ? error.stderr.trim() : "";
    const reason = diagnostic || (error instanceof Error ? error.message : String(error));
    return { notice: `whyline guard で判定できなかったため、この操作は止めません。\n${reason}` };
  }
}

async function guard(call: ReturnType<typeof readPreToolUse>, onlyHere: boolean) {
  const { cwd, command, edits, elsewhere } = hookTargets(call);
  if (command !== undefined) return guardCommand(cwd, command);
  const answers = [await answerOf(async () => ({ denied: await guardEdits(edits) }))];
  if (!onlyHere) for (const root of elsewhere) answers.push(await answerOf(() => guardWorktree(root, call)));
  const lines = (key: keyof Answer) => answers.flatMap((answer) => answer[key] ?? []).join("\n");
  const [denied, notice] = [lines("denied"), lines("notice")];
  // One patch is all or nothing, so a single reason is enough to stop it.
  if (denied) return { denied };
  return { notice };
}

export async function runGuard() {
  let call: ReturnType<typeof readPreToolUse>;
  const args = process.argv.slice(2);
  const onlyHere = args[0] === ONLY_HERE;
  try {
    if (args.length > Number(onlyHere)) throw new Error("Usage: whyline guard");
    disableLazyFetch();
    call = readPreToolUse();
  } catch (error) {
    console.error("whyline guard:", error instanceof Error ? error.message : error);
    process.exitCode = 1; // Exit 2 would block the edit needed to fix the ledger.
    return;
  }

  const { denied, notice } = await answerOf(() => guard(call, onlyHere));
  if (denied) console.log(deny(denied));
  else if (notice) console.log(notifyBeforeTool(notice));
}

if (import.meta.main) await runGuard();
