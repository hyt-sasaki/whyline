import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { readCueFile, readToml } from "../external/cue.ts";
import { git, nulList, streamDiff } from "../external/git.ts";
import { hookArguments, shellPaths } from "../external/shell.ts";
import { ledgerFiles } from "./ledger-files.ts";
import {
  PATH_TABLE, type PathTable, type Side, classifier, committedChanges,
  longestMatch, losesPaths, prefixesOf, readPrefixes, readTable, sideClassifier,
} from "./paths.ts";
import { mixed, onlyRows, rowChanges, splitFix } from "./path-rows.ts";
import { nodePermissions } from "./permissions.ts";

export { pathMismatches } from "./paths.ts";

// Inspect literal run strings and arrays of strings, never executing repository tasks.
function taskPaths(mise: string, manifest: string, parse: (path: string, text: string) => unknown): string[] {
  const commands: string[] = [];
  if (mise) {
    const config = parse("mise.toml", mise) as { tasks?: Record<string, { run?: unknown }> };
    for (const task of Object.values(config.tasks ?? {})) {
      const run = task?.run;
      if (typeof run === "string") commands.push(run);
      else if (Array.isArray(run)) commands.push(...run.filter((item): item is string => typeof item === "string"));
    }
  }
  if (manifest) {
    const pkg = parse("package.json", manifest) as { scripts?: Record<string, unknown> };
    commands.push(...Object.values(pkg.scripts ?? {}).filter((item): item is string => typeof item === "string"));
  }
  return commands.flatMap(command => shellPaths(command, "task"));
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
        ? hookArguments([hook.command, ...hook.args])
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
  // Custom %(path) can quote non-ASCII names even with -z. The default format preserves them.
  for (const entry of nulList(git("ls-tree", "-rz", ref, "--"))) {
    const tab = entry.indexOf("\t");
    const path = entry.slice(tab + 1);
    // Match every name in the tree, but read only regular files.
    paths.push(path);
    if (entry.startsWith("100644 ") || entry.startsWith("100755 ")) {
      regular.add(path);
      if (settingFiles.has(path) || isAcceptanceTest(path)) {
        const [, , oid] = entry.slice(0, tab).split(" ");
        sources.push([path, oid]);
      }
    }
    if (entry.startsWith("160000 ")) gitlinks.add(path);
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
  // まだコミットしていない新しいファイルは git diff に出ない。
  const changed = [...nulList(git("diff", "--relative", "--name-only", "--no-renames", "-z", fork, "--", "ledger")),
    ...nulList(git("ls-files", "--others", "-z", "--", "ledger"))].filter((file) => file.endsWith(".cue"));
  // ほかのファイルの定義を使うファイルは単独で読めないので、候補に残す。
  const rows = changed.filter((file) => {
    if (!regular.has(file)) return false;
    const table = readCueFile(git("show", fork + ":./" + file));
    return !table || Object.keys(table.paths ?? {}).length > 0;
  });
  return { state: "removed", rows, changed };
}

function inspectSnapshot(
  ref: string, { regular: files, sources }: ReturnType<typeof trackedFiles>,
  eitherRef: Set<string>, needTable: boolean, label = ref,
) {
  const blobs = git.readBlobs(label, sources);
  const read = (path: string) => blobs.get(path)?.toString("utf8") ?? "";
  const parse = (path: string, text: string): unknown => {
    try {
      return path.endsWith(".toml") ? readToml(text) : JSON.parse(text);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${label}:${path} ${reason}`, { cause: error });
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
    const table = needTable ? readTableIn(dir, files) : empty;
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
    if (scanned.status !== 0) throw new Error(scanned.stderr.trim() || "受け入れテストの参照を調べられません");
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
  const from = inspectSnapshot(fork, before, eitherRef, review || changedTable || deleted);
  const to = inspectSnapshot(head, after, eitherRef, review || changedTable, "HEAD");
  const check = new Set([...from.check, ...to.check]);
  const gitlinks = new Set([...before.gitlinks, ...after.gitlinks]);
  const baseSnapshot = { table: from.table, files: new Set(before.paths) };
  const headSnapshot = { table: to.table, files: headFiles };
  const rows = changedTable ? rowChanges(baseSnapshot, headSnapshot,
    (!baseSnapshot.files.has(PATH_TABLE) || onlyRows(fork, before.regular)) && onlyRows(head, after.regular), check) : undefined;
  return { fork, paths, check, gitlinks, before: baseSnapshot, after: headSnapshot, rows };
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
  if (onMixed && mixed([...sides.values()], diff.rows)) {
    const table = readTable(files);
    // Even an unchanged table can have an empty nested row that needs its first file.
    const start = diff.rows ? diff.before : { ...diff.before, table };
    // 分類を 1 行も残さない差分は、どう分けても最後の回が SPEC-5tdj の違反になるので、順番を出さない。
    onMixed(losesPaths(diff.before.table.paths, table.paths)
      ? "分類を 1 行も残さない差分は、分けても main に入れられません。先に、比較元のコミットにあった分類の行を 1 行以上戻してから、whyline check をもう一度実行してください。"
      : splitFix(sides, diff.rows, start, diff.after, oldSide));
  }
  return changed.length ? `package ledger\nchanged: ${JSON.stringify(Object.fromEntries(changed))}\n` : "";
}

export function reviewChanges(base: string) {
  const committed = committedChanges(base);
  const diff = changes(committed, trackedFiles(committed.head), true);
  if (!diff) return;
  const { fork, paths, check, gitlinks } = diff;
  const from = classifier(check, prefixesOf(diff.before.table.paths));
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
  const options = ["--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules=none"];
  const stats = nulList(git("diff", ...options, "--find-renames=100%", "--numstat", "-z", fork, "HEAD", "--"));
  const added = { lines: 0, bytes: 0 };
  const deleted = { lines: 0, bytes: 0 };
  // A literal path also selects its children if a file replaced a directory or vice versa.
  // Restrict each group to its own side of the replacement so free children do not add bytes.
  const paths: Record<"AMT" | "DMT", string[]> = { AMT: [], DMT: [] };
  for (let i = 0; i < stats.length; i++) {
    const [, plus, minus, path] = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(stats[i])!;
    if (!path) { i += 2; continue; } // -z emits a separate old and new name for renames.
    if (!impl.has(path)) continue;
    // A gitlink records only a commit ID, not the change inside the submodule.
    if (gitlinks.has(path) || plus === "-" || minus === "-") return { unknown: path };
    added.lines += Number(plus);
    deleted.lines += Number(minus);
    if (plus !== "0") paths.AMT.push(path);
    else if (minus !== "0") paths.DMT.push(path);
  }

  // Stream raw bytes so a long line cannot overflow a buffer. Distinct indicators exclude ---/+++ headers.
  for (const [filter, names] of Object.entries(paths)) {
    if (!names.length) continue;
    let start = true;
    let side: typeof added | undefined;
    await streamDiff([
      "--literal-pathspecs", "diff", ...options, "--no-renames", "--unified=0", "--diff-filter=" + filter,
      "--output-indicator-new=>", "--output-indicator-old=<", fork, "HEAD", "--", ...names,
    ], (chunk) => {
      for (const byte of chunk) {
        if (start) {
          if (byte === "\\" && side) side.bytes--; // Git inserted a newline before its missing-LF notice.
          side = byte === ">" ? added : byte === "<" ? deleted : undefined;
        } else if (side) side.bytes++;
        start = byte === "\n";
      }
    });
  }
  return { added, deleted };
}
