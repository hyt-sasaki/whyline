import { spawnSync } from "node:child_process";
import { posix } from "node:path";
import { PATH_TABLE, type PathTable, type Side, classifier, git, matchesPrefix, prefixesOf } from "./paths.ts";

type Snapshot = { table: PathTable; files: Set<string> };
type Addition = { key: keyof PathTable; prefix: string; value: string; safe: boolean };
type Rows = { added: Addition[]; removed: string[]; other: boolean; exempt: boolean };

// Export the file on its own. Reading only the package's paths would hide a pending marker or requirement here.
export function onlyRows(ref: string, regular: Set<string>) {
  if (!regular.has(PATH_TABLE)) return false;
  const result = spawnSync("cue", ["export", "cue:", "-", "--out", "json"], {
    input: git("show", ref + ":" + PATH_TABLE), encoding: "utf8",
  });
  if (result.error) throw result.error;
  return result.status === 0 && Object.keys(JSON.parse(result.stdout)).every((key) => key === "paths" || key === "kinds");
}

export function rowChanges(before: Snapshot, after: Snapshot, pure: boolean, inferred: Set<string>): Rows {
  const added: Addition[] = [];
  const removed: string[] = [];
  const classify = classifier(new Set(), prefixesOf(before.table.paths));
  const baseFiles = [...before.files];
  const headFiles = [...after.files];
  let rewritten = !pure;
  for (const key of ["paths", "kinds"] as const) {
    const from = before.table[key];
    const to = after.table[key];
    const prefixes = prefixesOf(from);
    for (const [prefix, value] of Object.entries(to)) {
      if (Object.hasOwn(from, prefix)) continue;
      const previous = classify(prefix);
      const unchanged = (path: string) => {
        if (!matchesPrefix(path, prefix)) return true;
        const match = prefixes.find(([p]) => matchesPrefix(path, p));
        // An existing, longer prefix still wins, e.g. packages/rules/ inside a new packages/.
        if (match && match[0].length > prefix.length) return true;
        if (key === "paths" && prefix === path && inferred.has(path)) return false;
        return match?.[1] === value;
      };
      added.push({ key, prefix, value, safe: (previous === undefined || previous === "free") && baseFiles.every(unchanged) });
    }
    for (const [prefix, value] of Object.entries(from)) {
      if (Object.hasOwn(to, prefix)) {
        if (to[prefix] !== value) rewritten = true;
      } else {
        removed.push(prefix);
        if (headFiles.some((path) => matchesPrefix(path, prefix))) rewritten = true;
      }
    }
  }
  const exempt = !rewritten && added.length + removed.length > 0 && added.every((row) => row.safe);
  return { added, removed, other: rewritten || removed.length > 0 || !added.length, exempt };
}

function listFiles(files: string[], remaining: Set<string>) {
  if (files.length <= 8) return files;
  const groups = Map.groupBy(files, (path) => posix.dirname(path) + "/");
  return [...groups].flatMap(([dir, names]) => {
    // A folder means every remaining file below it, including subfolders and changes in later steps.
    if (dir === "./" || /\s/.test(dir) || [...remaining].some((path) => path.startsWith(dir) && !names.includes(path))) return names;
    return [`${dir} の下の ${names.length} 件`];
  });
}

export function splitFix(
  files: Map<string, Side | undefined>, rows: Rows | undefined, before: Snapshot, after: Snapshot,
  oldSide: (path: string) => Side | undefined,
) {
  const remaining = new Set(files.keys());
  const check: string[] = [];
  let impl: string[] = [];
  const firstCheck: string[] = [];
  const firstImpl: string[] = [];
  const firstRows: string[] = [];
  const laterCheck: string[] = [];
  const checkRows: string[] = [];
  const implRows: string[] = [];
  const nextClass = classifier(new Set(), prefixesOf(after.table.paths));
  for (const [path, side] of files) {
    if (side !== "impl") check.push(path);
    else if (!after.files.has(path) && rows?.removed.some((prefix) => matchesPrefix(path, prefix))) {
      // All removals of rows travel together. Delete a file first if it would be left unclassified.
      const next = nextClass(path);
      if (!next) firstImpl.push(path);
      else (next === "impl" ? impl : laterCheck).push(path);
    } else impl.push(path);
  }
  if (rows) {
    const parents = new Set([...Object.keys(before.table.paths), ...Object.keys(after.table.paths)]);
    const changedParents = [...parents].filter((p) => before.table.paths[p] !== after.table.paths[p]);
    for (const [prefix, additions] of Map.groupBy(rows.added, (row) => row.prefix)) {
      const matches = (path: string) => matchesPrefix(path, prefix);
      const label = `${PATH_TABLE} の「${prefix}」の行`;
      if (additions.every((row) => row.safe) && impl.some(matches) && !check.some(matches)) {
        // Land a child before a new or rewritten parent can take away its exemption.
        if (changedParents.some((p) => p !== prefix && matchesPrefix(prefix, p))) {
          firstRows.push(label);
          firstImpl.push(...impl.filter(matches));
          impl = impl.filter((path) => !matches(path));
        } else implRows.push(label);
        continue;
      }
      checkRows.push(label);
      // REQ-8x8h: a nested row cannot precede its first file. Land it under the old classification.
      if (![...before.files, ...check].some(matches) && prefix.includes("/")) {
        for (const path of impl.filter(matches)) {
          (oldSide(path) === "impl" ? firstImpl : firstCheck).push(path);
        }
        impl = impl.filter((path) => !matches(path));
      }
    }
    if (rows.other) checkRows.push(`${PATH_TABLE} のほかの変更`);
  }
  const steps: string[] = [];
  function add(paths: string[], labels: string[] = []) {
    if (!paths.length && !labels.length) return;
    const items = [...listFiles(paths, remaining), ...labels];
    for (const path of paths) remaining.delete(path);
    steps.push(`${steps.length + 1} 回目：${items.join("、")}。`);
  }
  add(firstCheck);
  add(firstImpl, firstRows);
  add(check, checkRows);
  add(laterCheck);
  add(impl, implRows);
  return `${steps.length} 回に分けて、この順で main に入れてください。${steps.join("")}`;
}
