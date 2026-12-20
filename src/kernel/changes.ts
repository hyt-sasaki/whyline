import { execFileSync } from "node:child_process";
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
  const tables = mise.split(/^\s*\[([^\]\n]+)\]\s*(?:#[^\n]*)?$/m);
  const commands = tables.flatMap((table, i) => {
    if (i % 2 !== 0 || !tables[i - 1]?.startsWith("tasks.")) return [];
    const run = table.match(/^\s*run\s*=\s*(\[(?:[^"'\]]|"[^"]*"|'[^']*')*\]|[^\n]+)/m)?.[1];
    return run ? Array.from(run.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'/g), (match) =>
      match[2] ?? JSON.parse(match[0]) as string) : [];
  });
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

function checkDependencies(ref: string): Set<string> {
  const files = new Set(nulList(git("ls-tree", "-rz", "--name-only", ref, "--")));
  const read = (path: string) => files.has(path) ? git("show", `${ref}:${path}`) : "";
  const result = new Set(taskPaths(read("mise.toml"), read("package.json")).filter((path) => files.has(path)));
  for (const test of files) {
    if (!test.startsWith("acceptance/") || !test.endsWith(".test.ts")) continue;
    const tokens = read(test).match(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60|[\w$]+|[^\s]/g)
      ?.filter((token) => !token.startsWith("//") && !token.startsWith("/*")) ?? [];
    for (const [i, token] of tokens.entries()) {
      if (token !== "from" && token !== "import" && token !== "require") continue;
      const call = token !== "from" && tokens[i + 1] === "(";
      if (token === "require" && !call) continue;
      const specifier = tokens[i + (call ? 2 : 1)]?.match(/^["'](\.\.?\/[^"']+)["']$/)?.[1];
      if (!specifier) continue;
      const path = posix.join(posix.dirname(test), specifier);
      if (files.has(path)) result.add(path);
    }
  }
  return result;
}

export function changedDefinition(files: string[], base: string): string {
  const fork = git("merge-base", base, "HEAD").trim();
  const paths = nulList(git("diff", "--name-only", "--no-renames", "-z", fork, "HEAD", "--"));
  if (!paths.length) return "";
  const prefixes = Object.entries(JSON.parse(execFileSync("cue", ["export", ...files, "-e", "paths", "--out", "json"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  })) as Record<string, PathClass>).sort(([a], [b]) => b.length - a.length);
  const check = new Set([...checkDependencies(fork), ...checkDependencies("HEAD")]);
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
