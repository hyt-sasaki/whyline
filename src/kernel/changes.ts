import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, extname, join, posix } from "node:path";
import { CannotEvaluate } from "../external/cannot-evaluate.ts";
import { isCueDiagnostic, readCueFile, readToml } from "../external/cue.ts";
import { changedBytes, changedLines, changedNames, filesAt, git } from "../external/git.ts";
import { hookArguments, possiblePaths, shellPaths } from "../external/shell.ts";
import { ledgerFiles } from "./ledger-files.ts";
import {
  PATH_TABLE, type PathTable, type Side, classifier, committedChanges,
  longestMatch, losesPaths, prefixesOf, readPrefixes, readTable, sideClassifier,
} from "./paths.ts";
import { type RowFiles, mixed, onlyRowEdits, rowChanges, splitFix } from "./path-rows.ts";
import { nodePermissions } from "./permissions.ts";

export { pathMismatches } from "./paths.ts";

type Task = { run?: unknown; run_windows?: unknown; file?: unknown };

// mise fills in {{…}} before the shell reads the line. A template can also run a command itself: {{exec(command="…")}}.
function misePaths(text: string) {
  const run = text.replace(/\{\{\s*(?:config_root|cwd)\s*\}\}\//g, "");
  const inside = [...run.matchAll(/\{\{.*?\}\}/gs)].flatMap(([template]) => possiblePaths(template));
  // {% if … %} can choose between whole commands, so its text is not one script.
  if (run.includes("{%")) return [...inside, ...possiblePaths(run)];
  return [...inside, ...shellPaths(run.replace(/\{\{.*?\}\}/gs, "_"), "task")];
}

// Inspect literal run strings and arrays of strings, never executing repository tasks.
function taskPaths(mise: string, manifest: string, parse: (path: string, text: string) => unknown): string[] {
  const paths: string[] = [];
  const isText = (item: unknown): item is string => typeof item === "string";
  if (mise) {
    const config = parse("mise.toml", mise) as { tasks?: Record<string, unknown> };
    for (const entry of Object.values(config.tasks ?? {})) {
      // A task can be just its commands: build = "node tools/build.ts".
      const task: Task = isText(entry) || Array.isArray(entry) ? { run: entry } : entry as Task ?? {};
      const steps = [task.run, task.run_windows, task.file].flat() as (string | { parallel?: unknown } | undefined)[];
      paths.push(...steps.flatMap((step) => isText(step) ? step : step?.parallel).filter(isText).flatMap(misePaths));
    }
  }
  if (manifest) {
    const pkg = parse("package.json", manifest) as { scripts?: Record<string, unknown> } | null;
    paths.push(...Object.values(pkg?.scripts ?? {}).filter(isText).flatMap(command => shellPaths(command, "task")));
  }
  return paths;
}

type Hook = { command?: unknown; args?: unknown };
type HookSettings = { hooks?: Record<string, { hooks?: Hook[] }[]> };

function hookPaths(settings: unknown): string[] {
  const paths: string[] = [];
  for (const group of Object.values((settings as HookSettings)?.hooks ?? {}).flat()) {
    if (!Array.isArray(group?.hooks)) continue;
    for (const hook of group.hooks) {
      if (typeof hook?.command !== "string") continue;
      paths.push(...(Array.isArray(hook.args)
        ? hookArguments([hook.command, ...hook.args as unknown[]])
        : shellPaths(hook.command, "hook")));
    }
  }
  return paths;
}

const hookFiles = [".claude/settings.json", ".codex/hooks.json", ".codex/config.toml"];
const settingFiles = new Set(["mise.toml", "package.json", ...hookFiles]);
const isAcceptanceTest = (path: string) => path.startsWith("acceptance/") && path.endsWith(".test.ts");

export function trackedFiles(ref: string) {
  const regular = new Set<string>();
  const gitlinks = new Set<string>();
  const paths: string[] = [];
  const sources: [path: string, oid: string][] = [];
  for (const { path, type, oid } of filesAt(ref)) {
    // Match every name in the tree, but read only regular files.
    paths.push(path);
    if (type === "file") {
      regular.add(path);
      if (settingFiles.has(path) || isAcceptanceTest(path)) sources.push([path, oid]);
    }
    if (type === "gitlink") gitlinks.add(path);
  }
  return { regular, paths, gitlinks, sources };
}

// Even an ignored file can shadow a committed one, so read the commit in its own worktree.
function withWorktree<T>(ref: string, read: (dir: string) => T) {
  const dir = join(tmpdir(), `whyline-resolve-${randomUUID()}`);
  git("-c", "core.hooksPath=/dev/null", "worktree", "add", "--detach", "--", dir, ref);
  try {
    return read(dir);
  } finally {
    git("worktree", "remove", "--force", "--", dir);
  }
}

// Read multi-file CUE as a package, so a row can use a definition from another file.
function readTableIn(dir: string, files: Set<string>) {
  return readTable(ledgerFiles("ledger", join(import.meta.dirname, "../../ledger/schema.cue"), files), dir);
}

/** 比較元のコミットの定義ファイルが壊れていると undefined。直す差分まで評価できなくなるので、読めないことでは止めない。 */
function readBaseTable(dir: string, files: Set<string>) {
  try {
    return readTableIn(dir, files);
  } catch (error) {
    if (!isCueDiagnostic(error)) throw error;
  }
}

/**
 * パスの分類が、手元にあるか、差分でなくなったか、はじめからないか。なくなったときは、比較元のコミットで行を書いていたファイル（rows）と、
 * ledger/ に足したか変えたファイル（changed）も返す。
 */
export function pathClasses({ fork }: Pick<CommittedChanges, "fork">, paths: Record<string, string>):
  { state: "present" | "absent" } | { state: "removed"; rows: string[]; changed: string[] } {
  if (Object.keys(paths).length) return { state: "present" };
  // 足しただけのファイルも、ほかのファイルの行を無効にできる。変わったファイルの種類からは、比較元のコミットに行があったかを推測しない。
  const { regular } = trackedFiles(fork);
  // ls-tree はいまのフォルダーから見たパスを返すので、読む所もそろえる。
  const folder = git("rev-parse", "--show-prefix").trimEnd();
  if (!losesPaths(withWorktree(fork, (dir) => readTableIn(join(dir, folder), regular)).paths, paths)) return { state: "absent" };
  const changed = changedNames(fork, "ledger").filter((file) => file.endsWith(".cue"));
  // ほかのファイルの定義を使うファイルは単独で読めないので、候補に残す。
  const rows = changed.filter((file) => {
    if (!regular.has(file)) return false;
    const table = readCueFile(git("show", fork + ":./" + file));
    return !table || Object.keys(table.paths ?? {}).length > 0;
  });
  return { state: "removed", rows, changed };
}

function inspectSnapshot<T extends PathTable | undefined>(
  ref: string, { regular: files, sources }: ReturnType<typeof trackedFiles>,
  eitherRef: Set<string>, needTable: boolean, tableIn: (dir: string, files: Set<string>) => T, label = ref,
) {
  const blobs = git.readBlobs(label, sources);
  const read = (path: string) => blobs.get(path)?.toString("utf8") ?? "";
  const parse = (path: string, text: string): unknown => {
    try {
      return path.endsWith(".toml") ? readToml(text) : JSON.parse(text);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new CannotEvaluate(`${label}:${path} ${reason}`, `${path} の書き方を直し、コミットしてください。`, { cause: error });
    }
  };
  const check = new Set(taskPaths(read("mise.toml"), read("package.json"), parse).filter((path) => files.has(path)));
  for (const path of hookFiles) {
    if (!files.has(path)) continue;
    const settings = parse(path, read(path));
    for (const file of hookPaths(settings)) if (files.has(file)) check.add(file);
  }
  const tests = [...blobs.keys()].filter(isAcceptanceTest).map((path) => [path, read(path)]);
  const empty: PathTable = { paths: {}, kinds: {} };
  if (!tests.length && !needTable) return { check, table: empty };

  return withWorktree(ref, (dir) => {
    const table = needTable ? tableIn(dir, files) : empty;
    if (!tests.length) return { check, table };

    // Only this kit-owned process loads the native parser and resolver, never project code.
    const worker = join(import.meta.dirname, "source-paths" + extname(import.meta.filename));
    const kit = join(import.meta.dirname, "../..");
    const dependencies = join(kit, "../..");
    // npm may hoist the published kit's native bindings alongside the scoped package.
    const kitRoot = basename(dependencies) === "node_modules" ? dependencies : kit;
    const scanned = spawnSync(process.execPath, [
      ...nodePermissions("scan", [dir, kitRoot]), worker, dir,
    ], {
      input: JSON.stringify({ tests, files: [...files] }), encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
    });
    if (scanned.error) throw scanned.error;
    if (scanned.status !== 0) throw new CannotEvaluate(scanned.stderr.trim() || "受け入れテストの参照を調べられません。", "acceptance/ のうち、上に出たファイルを直し、コミットしてください。");
    for (const path of JSON.parse(scanned.stdout) as string[]) if (eitherRef.has(path)) check.add(path);
    return { check, table };
  });
}

type CommittedChanges = ReturnType<typeof committedChanges>;

function changes(committed: CommittedChanges, after: ReturnType<typeof trackedFiles>, review = false, hasPaths = true) {
  const { fork, head, paths } = committed;
  if (!paths.length) return;
  const headFiles = new Set(after.paths);
  const deleted = paths.some((path) => !headFiles.has(path));
  // Removing the last impl row does not erase the old side of a deleted file.
  if (!hasPaths && !deleted) return;
  const before = trackedFiles(fork);
  const eitherRef = new Set([...before.regular, ...after.regular]);
  const changedTable = paths.includes(PATH_TABLE);
  const from = inspectSnapshot(fork, before, eitherRef, review || changedTable || deleted, readBaseTable);
  const broken = !from.table;
  const to = inspectSnapshot(head, after, eitherRef, review || changedTable || broken, readTableIn, "HEAD");
  const check = new Set([...from.check, ...to.check]);
  const gitlinks = new Set([...before.gitlinks, ...after.gitlinks]);
  // 壊れた分類の代わりに、直したあとの分類で側を決める。分類の変更は、行の足し引きだけでも検査側に数える。
  const baseSnapshot = { table: from.table ?? to.table, files: new Set(before.paths) };
  const headSnapshot = { table: to.table, files: headFiles };
  const tableFile = (ref: string, { table, files }: typeof baseSnapshot, regular: Set<string>) => {
    if (regular.has(PATH_TABLE)) return { table, text: git("show", ref + ":" + PATH_TABLE) };
    if (!files.has(PATH_TABLE) && ref === fork) return { table, text: "package ledger\n" };
  };
  let rows: ReturnType<typeof rowChanges> | undefined;
  if (changedTable && !broken) {
    const old = tableFile(fork, baseSnapshot, before.regular);
    const now = tableFile(head, headSnapshot, after.regular);
    rows = rowChanges(baseSnapshot, headSnapshot, !!old && !!now && onlyRowEdits(old, now), check);
  }
  /** 分類の行を書いた、ledger/paths.cue のほかのファイル。1 つだけでは読めないファイルがあれば undefined。 */
  const rowFiles = () => {
    const found: RowFiles = new Map();
    for (const path of paths) {
      if (path === PATH_TABLE || posix.dirname(path) !== "ledger" || !path.endsWith(".cue")) continue;
      const read = (ref: string, regular: Set<string>) => {
        const text = regular.has(path) ? git("show", ref + ":" + path) : "";
        const table = /\b(?:paths|kinds)\b/.test(text) ? readCueFile(text) : {};
        return table && { paths: {}, kinds: {}, ...table } as PathTable;
      };
      const [old, now] = [read(fork, before.regular), read(head, after.regular)];
      if (!old || !now) return;
      if ([old, now].some(({ paths, kinds }) => Object.keys({ ...paths, ...kinds }).length)) found.set(path, { before: old, after: now });
    }
    return found;
  };
  const baseTable = () => withWorktree(fork, (dir) => readBaseTable(dir, before.regular));
  return { fork, paths, check, gitlinks, broken, rowFiles, baseTable, before: baseSnapshot, after: headSnapshot, rows };
}

function mixedFix(diff: NonNullable<ReturnType<typeof changes>>, sides: Map<string, Side | undefined>, table: PathTable) {
  const again = " main に入れてから、whyline check をもう一度実行してください。";
  const rowFiles = diff.rowFiles();
  // Even an unchanged table can have an empty nested row that needs its first file.
  const old = diff.broken ? undefined : diff.rows ? diff.before.table : rowFiles?.size === 0 ? table : diff.baseTable();
  if (!old) {
    return "比較元のコミットの定義ファイル（ledger/）が壊れていて、分ける順番を調べられません。先に、それを直す変更だけを" + again;
  }
  // 分類を 1 行も残さない差分は、どう分けても最後の回が SPEC-5tdj の違反になるので、順番を出さない。
  if (losesPaths(old.paths, table.paths)) {
    return "分類を 1 行も残さない差分は、分けても main に入れられません。先に、比較元のコミットにあった分類の行を 1 行以上戻してから、whyline check をもう一度実行してください。";
  }
  if (!rowFiles) return "分ける順番を確認できません。先に、ledger/ の分類の行（paths と kinds）の変更だけを" + again;
  return splitFix(sides, diff.rows, { ...diff.before, table: old }, { ...diff.after, table },
    sideClassifier(prefixesOf(old.paths), diff.check), rowFiles, diff.check);
}

export function changedDefinition(
  files: string[], committed: CommittedChanges, after = trackedFiles(committed.head),
  hasPaths = true, onMixed?: (fix: string) => void,
): string {
  const diff = changes(committed, after, false, hasPaths);
  if (!diff) return "";
  const sideOf = sideClassifier(diff.rows ? prefixesOf(diff.after.table.paths) : readPrefixes(files), diff.check);
  const oldSide = sideClassifier(prefixesOf(diff.before.table.paths), diff.check);
  const changed: [string, Side][] = [];
  const sides = new Map<string, Side | undefined>();
  for (const path of diff.paths) {
    if (path === PATH_TABLE) {
      if (!diff.rows?.exempt) changed.push([path, "check"]);
      continue;
    }
    const side = diff.after.files.has(path) ? sideOf(path) : oldSide(path);
    sides.set(path, side);
    if (side) changed.push([path, side]);
  }
  const tableSide = diff.broken && diff.paths.includes(PATH_TABLE) ? ["check" as const] : [];
  if (onMixed && mixed([...sides.values(), ...tableSide], diff.rows)) {
    onMixed(mixedFix(diff, sides, readTable(files)));
  }
  return changed.length ? `package ledger\nchanged: ${JSON.stringify(Object.fromEntries(changed))}\n` : "";
}

export function reviewChanges(base: string) {
  const committed = committedChanges(base);
  const diff = changes(committed, trackedFiles(committed.head), true);
  if (!diff) return;
  const { fork, paths, check, gitlinks } = diff;
  const from = diff.broken ? () => undefined : classifier(check, prefixesOf(diff.before.table.paths));
  const to = classifier(check, prefixesOf(diff.after.table.paths));
  // Review classes use both tables, but a kind only counts where the path exists.
  const kinds = new Set<string>();
  for (const { table, files } of [diff.before, diff.after]) {
    const prefixes = prefixesOf(table.kinds);
    for (const path of paths) {
      if (files.has(path)) kinds.add(longestMatch(path, prefixes)?.[1] ?? "development");
    }
  }
  return {
    fork, gitlinks, added: diff.rows?.added ?? [],
    paths: paths.map((path) => ({ path, classes: [from(path), to(path)] })),
    kinds: ["product", "spec", "development"].filter((kind) => kinds.has(kind)),
  };
}

export async function implementationSize(fork: string, impl: Set<string>, gitlinks: Set<string>) {
  // Both names were classified, but an exact move (even of a binary) contributes no size.
  const added = { lines: 0, bytes: 0 };
  const deleted = { lines: 0, bytes: 0 };
  // A literal path also selects its children if a file replaced a directory or vice versa.
  // Restrict each group to its own side of the replacement so free children do not add bytes.
  const paths: Record<"AMT" | "DMT", string[]> = { AMT: [], DMT: [] };
  for (const { path, lines } of changedLines(fork)) {
    if (!impl.has(path)) continue;
    // A gitlink records only a commit ID, not the change inside the submodule.
    if (gitlinks.has(path) || !lines) return { unknown: path };
    added.lines += lines.added;
    deleted.lines += lines.deleted;
    if (lines.added) paths.AMT.push(path);
    else if (lines.deleted) paths.DMT.push(path);
  }

  for (const [filter, names] of Object.entries(paths)) {
    if (!names.length) continue;
    const bytes = await changedBytes(fork, filter, names);
    added.bytes += bytes.added;
    deleted.bytes += bytes.deleted;
  }
  return { added, deleted };
}
