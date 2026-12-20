import { execFileSync, spawnSync } from "node:child_process";
import { posix } from "node:path";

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

function trackedFiles(ref: string): Set<string> {
  return new Set(nulList(git("ls-tree", "-rz", "--format=%(objectmode) %(path)", ref, "--"))
    .filter((entry) => entry.startsWith("100644 ") || entry.startsWith("100755 ")).map((entry) => entry.slice(7)));
}

function checkDependencies(ref: string, files: Set<string>, eitherRef: Set<string>): Set<string> {
  const read = (path: string) => files.has(path) ? git("show", `${ref}:${path}`) : "";
  const result = new Set(taskPaths(read("mise.toml"), read("package.json")).filter((path) => files.has(path)));
  for (const test of files) {
    if (!test.startsWith("acceptance/") || !test.endsWith(".test.ts")) continue;
    const tokens = read(test).match(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60|[\w$]+|[^\s]/g)
      ?.filter((token) => !token.startsWith("//") && !token.startsWith("/*")) ?? [];
    for (const token of tokens) {
      // Whole literals cover both imports and fixture reads; snippets in strings are not parsed as code.
      const literal = token.match(/^(["'\x60])([^\r\n]+)\1$/)?.[2];
      if (!literal || (token[0] === "`" && literal.includes("${")) || posix.isAbsolute(literal)) continue;
      for (const path of [posix.normalize(literal), posix.join(posix.dirname(test), literal)]) {
        if (eitherRef.has(path)) result.add(path);
      }
    }
  }
  return result;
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

export function changedDefinition(files: string[], base: string): string {
  const fork = git("merge-base", base, "HEAD").trim();
  const diff = nulList(git("diff", "--name-status", "--no-renames", "-z", fork, "HEAD", "--"));
  // REQ-8nye permits implementation to remove a pending marker, but not add or edit it.
  const paths = diff.filter((path, i) =>
    i % 2 === 1 && !(diff[i - 1] === "D" && isPendingMarker(fork, path)));
  if (!paths.length) return "";
  const prefixes = Object.entries(JSON.parse(execFileSync("cue", ["export", ...files, "-e", "paths", "--out", "json"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  })) as Record<string, PathClass>).sort(([a], [b]) => b.length - a.length);
  const before = trackedFiles(fork);
  const after = trackedFiles("HEAD");
  const eitherRef = new Set([...before, ...after]);
  const check = new Set([...checkDependencies(fork, before, eitherRef), ...checkDependencies("HEAD", after, eitherRef)]);
  const changed: [string, Side][] = [];
  for (const path of paths) {
    if (check.has(path)) {
      changed.push([path, "check"]);
      continue;
    }
    const match = prefixes.find(([prefix]) => prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix)?.[1];
    if (match && match !== "free") changed.push([path, match === "impl" ? "impl" : "check"]);
  }
  return changed.length ? `package ledger\nchanged: ${JSON.stringify(Object.fromEntries(changed))}\n` : "";
}
