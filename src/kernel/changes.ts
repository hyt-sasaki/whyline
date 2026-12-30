import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, extname, join, posix } from "node:path";
import type { SyntaxNode } from "unbash";
import { readToml } from "../external/cue.ts";
import { git, nulList, streamDiff } from "../external/git.ts";
import { ledgerFiles } from "./ledger-files.ts";
import {
  PATH_TABLE, type PathTable, type Side, classifier, committedChanges,
  longestMatch, prefixesOf, readPrefixes, readTable, sideClassifier,
} from "./paths.ts";
import { mixed, onlyRows, rowChanges, splitFix } from "./path-rows.ts";
import { nodePermissions } from "./permissions.ts";

export { pathMismatches } from "./paths.ts";

// Inspect literal run strings and arrays of strings, never executing repository tasks.
// Shell expansion, inline code and arbitrary interpreter options are not resolved.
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
  return commands.flatMap((command) => {
    const paths: string[] = [];
    let words: string[] = [];
    const collect = () => {
      const [program, ...args] = words;
      words = [];
      if (!program) return;
      const interpreter = /^(?:node|tsx|bun|bash|sh|python[23]?|ruby)$/.test(posix.basename(program));
      const operand = (interpreter && !args.some((arg) => /^(-[cep]|--(?:eval|print))(?:=|$)/.test(arg)))
        ? args.find((arg) => !arg.startsWith("-")) : program.includes("/") ? program : undefined;
      if (operand && !operand.startsWith("/") && !operand.startsWith("-")) paths.push(posix.normalize(operand));
    };
    for (const token of command.matchAll(/"([^"]*)"|'([^']*)'|([;|&\n]+)|#[^\n]*|([^\s"'#;|&]+)/g)) {
      if (token[3] || token[0].startsWith("#")) collect();
      else words.push(token[1] ?? token[2] ?? token[4]);
    }
    collect();
    return paths;
  });
}

type Hook = { command?: unknown; args?: unknown };
type HookSettings = { hooks?: Record<string, { hooks?: Hook[] }[]> };

function hookPaths(settings: unknown): string[] {
  // Load the parser only for hook settings. The guard's argv drops the program's directory.
  const require = createRequire(import.meta.url);
  const { parse, forEachChild }: typeof import("unbash") = require("unbash");
  const paths: string[] = [];
  function visit(node: SyntaxNode) {
    if (node.type === "Word") {
      const first = node.parts?.[0];
      const root = first?.type === "DoubleQuoted" ? first.parts[0] : first;
      const expansion = root?.type === "SimpleExpansion" || root?.type === "ParameterExpansion"
        || root?.type === "CommandExpansion";
      paths.push(expansion && node.value.startsWith(root.text + "/") ? node.value.slice(root.text.length + 1) : node.value);
    }
    forEachChild(node, visit);
  }

  for (const group of Object.values((settings as HookSettings)?.hooks ?? {}).flat()) {
    if (!Array.isArray(group?.hooks)) continue;
    for (const hook of group.hooks) {
      if (typeof hook?.command !== "string") continue;
      if (!Array.isArray(hook.args)) {
        visit(parse(hook.command));
        continue;
      }
      // Exec form passes each word literally, including whitespace and shell metacharacters.
      for (const arg of [hook.command, ...hook.args]) {
        if (typeof arg === "string") paths.push(arg.replace(/^\$(?:\w+|\{[^}]+\}|\(.*?\))\//s, ""));
      }
    }
  }
  return paths.map((path) => posix.normalize(path));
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

  // Even an ignored file can shadow the committed target of an extensionless require.
  const dir = join(tmpdir(), `whyline-resolve-${randomUUID()}`);
  git("-c", "core.hooksPath=/dev/null", "worktree", "add", "--detach", "--", dir, ref);
  try {
    // Read multi-file CUE as a package in the same isolated snapshot used for module resolution.
    const schema = join(import.meta.dirname, "../../ledger/schema.cue");
    const table = needTable ? readTable(ledgerFiles("ledger", schema, files), dir) : empty;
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
  } finally {
    git("worktree", "remove", "--force", "--", dir);
  }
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
    // Even an unchanged table can have an empty nested row that needs its first file.
    const start = diff.rows ? diff.before : { ...diff.before, table: readTable(files) };
    onMixed(splitFix(sides, diff.rows, start, diff.after, oldSide));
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
