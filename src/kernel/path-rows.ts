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
  const removed = new Set<string>();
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
      } else if (headFiles.some((path) => matchesPrefix(path, prefix))) rewritten = true;
      else removed.add(prefix);
    }
  }
  const other = rewritten || (!added.length && !removed.size);
  return { added, removed: [...removed], other, exempt: !other && added.every((row) => row.safe) };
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
  const firstCheckRows: string[] = [];
  const firstImpl: string[] = [];
  const firstRows: string[] = [];
  const checkRows: string[] = [];
  const implRows: string[] = [];
  // An unused nested row is allowed only when the whole top-level folder is gone (REQ-8x8h).
  const deleted = [...files.keys()].filter((path) => !after.files.has(path));
  const deletedImpl = deleted.filter((path) => files.get(path) === "impl");
  const top = (path: string) => path.slice(0, path.indexOf("/") + 1);
  const gone = new Set(deletedImpl.map(top).filter(Boolean));
  for (const path of after.files) gone.delete(top(path));
  const paired = rows?.removed.filter((prefix) => deletedImpl.some((path) => matchesPrefix(path, prefix))) ?? [];
  const checkLast = new Set<string>();
  const kept = rows ? { ...after.table.paths, ...after.table.kinds } : undefined;
  for (const prefix of Object.keys({ ...before.table.paths, ...before.table.kinds })) {
    if (!gone.has(top(prefix)) || (kept && !Object.hasOwn(kept, prefix))) continue;
    // A retained row matching only checks needs one of them until the folder disappears.
    if (!deleted.some((path) => files.get(path) !== "check" && matchesPrefix(path, prefix))) checkLast.add(top(prefix));
  }
  for (const [path, side] of files) {
    const folder = top(path);
    if (!after.files.has(path) && (rows || gone.has(folder))) {
      // Delete implementation files before a new or rewritten parent changes their side.
      const lastImpl = gone.has(folder) && !checkLast.has(folder);
      if (side === "impl" || (!side && lastImpl)) firstImpl.push(path);
      else if (lastImpl || (!gone.has(folder) && paired.some((p) => matchesPrefix(path, p)))) firstCheck.push(path);
      else check.push(path);
    } else (side === "impl" ? impl : check).push(path);
  }
  if (rows) {
    let other = rows.other;
    for (const prefix of rows.removed) {
      // Send the row with its last matching file. Checks under a retiring parent can go first.
      const label = `${PATH_TABLE} の「${prefix}」の行`;
      const matches = (path: string) => matchesPrefix(path, prefix);
      if (check.some(matches)) other = true;
      else if (firstImpl.some(matches)) firstRows.push(label);
      else if (firstCheck.some(matches)) firstCheckRows.push(label);
      else other = true;
    }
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
    if (other) checkRows.push(`${PATH_TABLE} のほかの変更`);
  }
  const steps: string[] = [];
  function add(paths: string[], labels: string[] = []) {
    if (!paths.length && !labels.length) return;
    const items = [...listFiles(paths, remaining), ...labels];
    for (const path of paths) remaining.delete(path);
    steps.push(`${steps.length + 1} 回目：${items.join("、")}。`);
  }
  add(firstCheck, firstCheckRows);
  add(firstImpl, firstRows);
  add(check, checkRows);
  add(impl, implRows);
  return `${steps.length} 回に分けて、この順で main に入れてください。${steps.join("")}`;
}
