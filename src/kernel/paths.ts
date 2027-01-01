import { readFileSync } from "node:fs";
import { TESTED_ID } from "./id.ts";
import { exportExpression, exportPaths, matchesPendingMarker } from "../external/cue.ts";
import { git, nulList } from "../external/git.ts";

export type Side = "check" | "impl";
type PathClass = Side | "hard" | "contract" | "free";
export const PATH_TABLE = "ledger/paths.cue";
export type PathTable = { paths: Record<string, PathClass>; kinds: Record<string, string> };

export function matchesPrefix(path: string, prefix: string) {
  return prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix;
}

/** 分類が 1 行以上あったのに、1 行もなくなる変更か。 */
export function losesPaths(before: Record<string, string>, after: Record<string, string>) {
  return Object.keys(before).length > 0 && Object.keys(after).length === 0;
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

export const PENDING_DIR = "ledger/pending/";

export function pendingMarker(id: string) {
  return { path: `${PENDING_DIR}${id}.cue`, lines: ["package ledger", `pending: "${id}": true`] };
}

export function pendingMarkerId(path: string) {
  if (!path.startsWith(PENDING_DIR)) return;
  return new RegExp(`^(${TESTED_ID})\\.cue$`).exec(path.slice(PENDING_DIR.length))?.[1];
}

export function isPendingMarker(path: string, ref?: string) {
  const req = pendingMarkerId(path);
  if (!req) return false;
  return matchesPendingMarker(ref ? git("show", ref + ":" + path) : readFileSync(path, "utf8"), req);
}

export function committedChanges(base: string) {
  const head = git("rev-parse", "HEAD").trim();
  const fork = git("merge-base", base, head).trim();
  const diff = nulList(git("diff", "--name-status", "--no-renames", "--ignore-submodules=none", "-z", fork, head, "--"));
  // REQ-8nye permits implementation to remove a pending marker, but not add or edit it.
  const paths = diff.filter((path, i) =>
    i % 2 === 1 && !(diff[i - 1] === "D" && isPendingMarker(path, fork)));
  return { fork, head, paths };
}

export function readTable(files: string[], cwd?: string): PathTable {
  const [paths, kinds] = JSON.parse(exportExpression(files, "[paths, kinds]", { cwd }));
  return { paths, kinds };
}

export function readPrefixes(files: string[]) {
  return prefixesOf(JSON.parse(exportExpression(files, "paths")) as PathTable["paths"]);
}

export async function readPrefixesAsync(files: string[]) {
  return prefixesOf(await exportPaths(files) as PathTable["paths"]);
}

export function prefixesOf<T extends string>(paths: Record<string, T>) {
  return Object.entries(paths).sort(([a], [b]) => b.length - a.length);
}

export function longestMatch<T extends string>(path: string, prefixes: [string, T][]) {
  return prefixes.find(([prefix]) => matchesPrefix(path, prefix));
}

export function classifier(check: Set<string>, prefixes: [string, PathClass][]) {
  return (path: string) => {
    const [prefix, match] = longestMatch(path, prefixes) ?? [];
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
