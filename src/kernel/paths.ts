import { execFile, execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { promisify } from "node:util";

export type Side = "check" | "impl";
type PathClass = Side | "hard" | "contract" | "free";

export const git = (...args: string[]) => execFileSync("git", args, {
  encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
});
export const nulList = (value: string) => value.split("\0").filter(Boolean);

export function requireBase(refs = ["refs/remotes/origin/main", "refs/heads/main"]) {
  for (const ref of refs) {
    const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], { encoding: "utf8" });
    if (result.error) throw result.error;
    if (result.status === 0) return result.stdout.trim();
    if (result.status !== 1) throw new Error(result.stderr.trim() || "git rev-parse failed");
  }
  throw new Error(`git base not found: ${refs.join(", ")}`);
}

// Use the same two directories and schema for a working tree and for committed regular files.
export function ledgerFiles(dir: string, schema = join(dir, "schema.cue"), tracked?: ReadonlySet<string>) {
  const cueIn = (d: string) => {
    const files = tracked ? [...tracked].filter((file) => posix.dirname(file) === d)
      : readdirSync(d).map((name) => join(d, name));
    return files.filter((file) => file.endsWith(".cue")).sort();
  };
  const pending = tracked ? posix.join(dir, "pending") : join(dir, "pending");
  let files;
  try {
    files = cueIn(dir);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new Error("ledger/ が見つかりません。定義ファイルのあるリポジトリの最上位で実行してください。");
    }
    throw error;
  }
  if (tracked || existsSync(pending)) files.push(...cueIn(pending));
  return files.includes(schema) ? files : [schema, ...files];
}

export function matchesPrefix(path: string, prefix: string) {
  return prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix;
}

export function isPendingMarker(path: string, ref?: string) {
  const req = /^ledger\/pending\/(REQ-[0-9a-hjkmnp-tv-z]{4})\.cue$/.exec(path)?.[1];
  if (!req) return false;
  const result = spawnSync("cue", ["export", "cue:", "-", "--out", "json"], {
    input: ref ? git("show", ref + ":" + path) : readFileSync(path, "utf8"), encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) return false;
  return JSON.stringify(JSON.parse(result.stdout)) === JSON.stringify({ pending: { [req]: true } });
}

export function committedChanges(base: string) {
  const fork = git("merge-base", base, "HEAD").trim();
  const diff = nulList(git("diff", "--name-status", "--no-renames", "--ignore-submodules=none", "-z", fork, "HEAD", "--"));
  // REQ-8nye permits implementation to remove a pending marker, but not add or edit it.
  const paths = diff.filter((path, i) =>
    i % 2 === 1 && !(diff[i - 1] === "D" && isPendingMarker(path, fork)));
  return { fork, paths };
}

const prefixArgs = (files: string[]) => ["export", ...files, "-e", "paths", "--out", "json"];

export function readPrefixes(files: string[], cwd?: string) {
  return parsePrefixes(execFileSync("cue", prefixArgs(files), {
    cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }));
}

export async function readPrefixesAsync(files: string[]) {
  const { stdout } = await promisify(execFile)("cue", prefixArgs(files));
  return parsePrefixes(stdout);
}

function parsePrefixes(data: string) {
  const paths = JSON.parse(data) as Record<string, PathClass>;
  return Object.entries(paths).sort(([a], [b]) => b.length - a.length);
}

export function classifier(check: Set<string>, prefixes: [string, PathClass][]) {
  return (path: string) => {
    const match = prefixes.find(([prefix]) => matchesPrefix(path, prefix))?.[1];
    return match !== "impl" && check.has(path) ? "check" : match;
  };
}

export function sideClassifier(prefixes: [string, PathClass][], check = new Set<string>()) {
  const classify = classifier(check, prefixes);
  return (path: string): Side | undefined => {
    const match = classify(path);
    if (match && match !== "free") return match === "impl" ? "impl" : "check";
  };
}
