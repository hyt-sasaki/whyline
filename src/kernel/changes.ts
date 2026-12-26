import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { basename, extname, join, posix } from "node:path";
import { ledgerFiles } from "./ledger-files.ts";
import { nodePermissions } from "./permissions.ts";

type Side = "check" | "impl";
type PathClass = Side | "hard" | "contract" | "free";
const git = (...args: string[]) => execFileSync("git", args, {
  encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
});
const nulList = (value: string) => value.split("\0").filter(Boolean);

// Inspect literal run strings and arrays of strings, never executing repository tasks.
// Shell expansion, inline code and arbitrary interpreter options are not resolved.
function taskPaths(mise: string, manifest: string): string[] {
  const commands: string[] = [];
  if (mise) {
    const config = JSON.parse(execFileSync("cue", ["export", "toml:", "-", "--out", "json"], {
      input: mise, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"],
    })) as { tasks?: Record<string, { run?: unknown }> };
    for (const task of Object.values(config.tasks ?? {})) {
      const run = task?.run;
      if (typeof run === "string") commands.push(run);
      else if (Array.isArray(run)) commands.push(...run.filter((item): item is string => typeof item === "string"));
    }
  }
  if (manifest) {
    const pkg = JSON.parse(manifest) as { scripts?: Record<string, unknown> };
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

export function trackedFiles(ref: string) {
  const regular = new Set<string>();
  const gitlinks = new Set<string>();
  const paths: string[] = [];
  // Custom %(path) can quote non-ASCII names even with -z. The default format preserves them.
  for (const entry of nulList(git("ls-tree", "-rz", ref, "--"))) {
    const path = entry.slice(entry.indexOf("\t") + 1);
    // Match every name in the tree, but read only regular files.
    paths.push(path);
    if (entry.startsWith("100644 ") || entry.startsWith("100755 ")) regular.add(path);
    if (entry.startsWith("160000 ")) gitlinks.add(path);
  }
  return { regular, paths, gitlinks };
}

function matchesPrefix(path: string, prefix: string): boolean {
  return prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix;
}

export function pathMismatches(files: string[], head: string[]) {
  const [paths, kinds] = JSON.parse(execFileSync("cue", ["export", ...files, "-e", "[paths, kinds]", "--out", "json"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  })) as Record<string, string>[];
  const matches = (prefix: string) => head.some((path) => matchesPrefix(path, prefix));
  const unmatchedPrefixes = Object.keys({ ...paths, ...kinds }).filter((prefix) => {
    const slash = prefix.indexOf("/");
    return slash !== -1 && !matches(prefix) && matches(prefix.slice(0, slash + 1));
  });

  const classifications = Object.keys(paths);
  const unclassified = new Set<string>();
  if (classifications.length) {
    for (const path of head) {
      if (classifications.some((prefix) => matchesPrefix(path, prefix))) continue;
      const slash = path.indexOf("/");
      unclassified.add(slash === -1 ? path : path.slice(0, slash + 1));
    }
  }
  return { unmatchedPrefixes, unclassified };
}

function inspectSnapshot(ref: string, files: Set<string>, eitherRef: Set<string>, review: boolean) {
  const read = (path: string) => files.has(path) ? git("show", `${ref}:${path}`) : "";
  const check = new Set(taskPaths(read("mise.toml"), read("package.json")).filter((path) => files.has(path)));
  const tests = [...files].filter((path) => path.startsWith("acceptance/") && path.endsWith(".test.ts"))
    .map((path) => [path, read(path)]);
  if (!tests.length && !review) return { check, prefixes: [] };

  // Even an ignored file can shadow the committed target of an extensionless require.
  const dir = join(tmpdir(), `whyline-resolve-${randomUUID()}`);
  git("-c", "core.hooksPath=/dev/null", "worktree", "add", "--detach", "--", dir, ref);
  try {
    // Read multi-file CUE as a package in the same isolated snapshot used for module resolution.
    const schema = join(import.meta.dirname, "../../ledger/schema.cue");
    const prefixes = review ? readPrefixes(ledgerFiles("ledger", schema, files), dir) : [];
    if (!tests.length) return { check, prefixes };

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
    return { check, prefixes };
  } finally {
    git("worktree", "remove", "--force", "--", dir);
  }
}

function isPendingMarker(ref: string, path: string): boolean {
  const req = /^ledger\/pending\/(REQ-[0-9a-hjkmnp-tv-z]{4})\.cue$/.exec(path)?.[1];
  if (!req) return false;
  const result = spawnSync("cue", ["export", "cue:", "-", "--out", "json"], {
    input: git("show", ref + ":" + path), encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) return false;
  return JSON.stringify(JSON.parse(result.stdout)) === JSON.stringify({ pending: { [req]: true } });
}

function changes(base: string, after: ReturnType<typeof trackedFiles>, review = false) {
  const fork = git("merge-base", base, "HEAD").trim();
  const diff = nulList(git("diff", "--name-status", "--no-renames", "--ignore-submodules=none", "-z", fork, "HEAD", "--"));
  // REQ-8nye permits implementation to remove a pending marker, but not add or edit it.
  const paths = diff.filter((path, i) =>
    i % 2 === 1 && !(diff[i - 1] === "D" && isPendingMarker(fork, path)));
  if (!paths.length) return;
  const before = trackedFiles(fork);
  const eitherRef = new Set([...before.regular, ...after.regular]);
  const from = inspectSnapshot(fork, before.regular, eitherRef, review);
  const to = inspectSnapshot("HEAD", after.regular, eitherRef, review);
  const check = new Set([...from.check, ...to.check]);
  const gitlinks = new Set([...before.gitlinks, ...after.gitlinks]);
  return { fork, paths, check, gitlinks, before: from.prefixes, after: to.prefixes };
}

function readPrefixes(files: string[], cwd?: string) {
  return Object.entries(JSON.parse(execFileSync("cue", ["export", ...files, "-e", "paths", "--out", "json"], {
    cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  })) as Record<string, PathClass>).sort(([a], [b]) => b.length - a.length);
}

function classifier(check: Set<string>, prefixes: ReturnType<typeof readPrefixes>) {
  return (path: string) => {
    const match = prefixes.find(([prefix]) => matchesPrefix(path, prefix))?.[1];
    return match !== "impl" && check.has(path) ? "check" : match;
  };
}

export function changedDefinition(files: string[], base: string, after = trackedFiles("HEAD")): string {
  const diff = changes(base, after);
  if (!diff) return "";
  const classify = classifier(diff.check, readPrefixes(files));
  const changed: [string, Side][] = [];
  for (const path of diff.paths) {
    const match = classify(path);
    if (match && match !== "free") changed.push([path, match === "impl" ? "impl" : "check"]);
  }
  return changed.length ? `package ledger\nchanged: ${JSON.stringify(Object.fromEntries(changed))}\n` : "";
}

export function reviewChanges(base: string) {
  const diff = changes(base, trackedFiles("HEAD"), true);
  if (!diff) return;
  const { fork, paths, check, gitlinks } = diff;
  const from = classifier(check, diff.before);
  const to = classifier(check, diff.after);
  return { fork, gitlinks, paths: paths.map((path) => ({ path, classes: [from(path), to(path)] })) };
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
    const patch = spawn("git", [
      "--literal-pathspecs", "diff", ...options, "--no-renames", "--unified=0", "--diff-filter=" + filter,
      "--output-indicator-new=>", "--output-indicator-old=<", fork, "HEAD", "--", ...names,
    ], { stdio: ["ignore", "pipe", "inherit"] });
    const done = once(patch, "close");
    let start = true;
    let side: typeof added | undefined;
    for await (const chunk of patch.stdout.setEncoding("latin1")) {
      for (const byte of chunk) {
        if (start) {
          if (byte === "\\" && side) side.bytes--; // Git inserted a newline before its missing-LF notice.
          side = byte === ">" ? added : byte === "<" ? deleted : undefined;
        } else if (side) side.bytes++;
        start = byte === "\n";
      }
    }
    if ((await done)[0] !== 0) throw new Error("実装の差分を取得できません。");
  }
  return { added, deleted };
}
