// Keep this module native JS so every edit can run without a TypeScript loader or a build.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

/** @import * as api from "./paths.js" */

/** @type {typeof api.git} */
export const git = (...args) => execFileSync("git", args, {
  encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
});
/** @type {typeof api.nulList} */
export const nulList = (value) => value.split("\0").filter(Boolean);

/** @type {typeof api.requireBase} */
export const requireBase = (refs = ["refs/remotes/origin/main", "refs/heads/main"]) => {
  for (const ref of refs) {
    const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], { encoding: "utf8" });
    if (result.error) throw result.error;
    if (result.status === 0) return result.stdout.trim();
    if (result.status !== 1) throw new Error(result.stderr.trim() || "git rev-parse failed");
  }
  throw new Error(`git base not found: ${refs.join(", ")}`);
};

// Use the same two directories and schema for a working tree and for committed regular files.
/** @type {typeof api.ledgerFiles} */
export const ledgerFiles = (dir, schema = join(dir, "schema.cue"), tracked) => {
  /** @param {string} d */
  const cueIn = (d) => {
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
};

/** @type {typeof api.matchesPrefix} */
export const matchesPrefix = (path, prefix) => {
  return prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix;
};

/** @type {typeof api.isPendingMarker} */
export const isPendingMarker = (path, ref) => {
  const req = /^ledger\/pending\/(REQ-[0-9a-hjkmnp-tv-z]{4})\.cue$/.exec(path)?.[1];
  if (!req) return false;
  const result = spawnSync("cue", ["export", "cue:", "-", "--out", "json"], {
    input: ref ? git("show", ref + ":" + path) : readFileSync(path, "utf8"), encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) return false;
  return JSON.stringify(JSON.parse(result.stdout)) === JSON.stringify({ pending: { [req]: true } });
};

/** @type {typeof api.committedChanges} */
export const committedChanges = (base) => {
  const fork = git("merge-base", base, "HEAD").trim();
  const diff = nulList(git("diff", "--name-status", "--no-renames", "--ignore-submodules=none", "-z", fork, "HEAD", "--"));
  // REQ-8nye permits implementation to remove a pending marker, but not add or edit it.
  const paths = diff.filter((path, i) =>
    i % 2 === 1 && !(diff[i - 1] === "D" && isPendingMarker(path, fork)));
  return { fork, paths };
};

/** @type {typeof api.readPrefixes} */
export const readPrefixes = (files, cwd) => {
  return Object.entries(JSON.parse(execFileSync("cue", ["export", ...files, "-e", "paths", "--out", "json"], {
    cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }))).sort(([a], [b]) => b.length - a.length);
};

/** @type {typeof api.classifier} */
export const classifier = (check, prefixes) => {
  return (path) => {
    const match = prefixes.find(([prefix]) => matchesPrefix(path, prefix))?.[1];
    return match !== "impl" && check.has(path) ? "check" : match;
  };
};

/** @type {typeof api.sideClassifier} */
export const sideClassifier = (files, check = new Set()) => {
  const classify = classifier(check, readPrefixes(files));
  return (path) => {
    const match = classify(path);
    if (match && match !== "free") return match === "impl" ? "impl" : "check";
  };
};
