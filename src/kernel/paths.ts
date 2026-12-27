import { execFile, execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";

export type Side = "check" | "impl";
type PathClass = Side | "hard" | "contract" | "free";
export const PATH_TABLE = "ledger/paths.cue";
export type PathTable = { paths: Record<string, PathClass>; kinds: Record<string, string> };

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

export function matchesPrefix(path: string, prefix: string) {
  return prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix;
}

export function pathMismatches(paths: Record<string, string>, kinds: Record<string, string>, head: string[]) {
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

export function readTable(files: string[], cwd?: string): PathTable {
  const [paths, kinds] = JSON.parse(execFileSync("cue", ["export", ...files, "-e", "[paths, kinds]", "--out", "json"], {
    cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }));
  return { paths, kinds };
}

const prefixArgs = (files: string[]) => ["export", ...files, "-e", "paths", "--out", "json"];

export function readPrefixes(files: string[]) {
  const stdout = execFileSync("cue", prefixArgs(files), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return prefixesOf(JSON.parse(stdout) as PathTable["paths"]);
}

export async function readPrefixesAsync(files: string[]) {
  const { stdout } = await promisify(execFile)("cue", prefixArgs(files));
  return prefixesOf(JSON.parse(stdout) as PathTable["paths"]);
}

export function prefixesOf<T extends string>(paths: Record<string, T>) {
  return Object.entries(paths).sort(([a], [b]) => b.length - a.length);
}

export function classifier(check: Set<string>, prefixes: [string, PathClass][]) {
  return (path: string) => {
    const [prefix, match] = prefixes.find(([prefix]) => matchesPrefix(path, prefix)) ?? [];
    if (match === "impl" || (match === "free" && prefix === path)) return match;
    return check.has(path) ? "check" : match;
  };
}

export function sideClassifier(prefixes: [string, PathClass][], check = new Set<string>()) {
  const classify = classifier(check, prefixes);
  return (path: string): Side | undefined => {
    const match = classify(path);
    if (match && match !== "free") return match === "impl" ? "impl" : "check";
  };
}
