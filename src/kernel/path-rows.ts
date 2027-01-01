import { posix } from "node:path";
import { readCueFile } from "../external/cue.ts";
import { git } from "../external/git.ts";
import { PATH_TABLE, type PathTable, type Side, classifier, losesPaths, matchesPrefix, pathMismatches, prefixesOf, sideClassifier } from "./paths.ts";

type Snapshot = { table: PathTable; files: Set<string> };
type Addition = { key: keyof PathTable; prefix: string; value: string; safe: boolean };
type Rows = ReturnType<typeof rowChanges>;

// Export the file on its own. Reading only the package's paths would hide a pending marker or requirement here.
export function onlyRows(ref: string, regular: Set<string>) {
  if (!regular.has(PATH_TABLE)) return false;
  const table = readCueFile(git("show", ref + ":" + PATH_TABLE));
  return table !== undefined && Object.keys(table).every((key) => key === "paths" || key === "kinds");
}

export function rowChanges(before: Snapshot, after: Snapshot, pure: boolean, inferred: Set<string>) {
  const added: Addition[] = [];
  const removed = new Set<string>();
  const classify = classifier(new Set(), prefixesOf(before.table.paths));
  const baseFiles = [...before.files];
  const headFiles = [...after.files];
  const rewritten = new Set<string>();
  let removable = true;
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
        if (to[prefix] !== value) rewritten.add(prefix);
      } else {
        removed.add(prefix);
        if (headFiles.some((path) => matchesPrefix(path, prefix))) removable = false;
      }
    }
  }
  const named = [...new Set([...added.map((row) => row.prefix), ...removed])].filter((p) => !rewritten.has(p));
  const other = !pure || rewritten.size > 0 || !named.length;
  const exempt = !other && removable && added.every((row) => row.safe);
  return { added, named, rewritten: [...rewritten], other, pure, inferred, exempt };
}

export function mixed(sides: (Side | undefined)[], rows: Rows | undefined) {
  return sides.includes("impl") && (sides.includes("check") || rows?.exempt === false);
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

type Step = { paths: string[]; names: string[]; other: boolean };

function join(batch: Step[]): Step {
  return { paths: batch.flatMap((p) => p.paths), names: batch.flatMap((p) => p.names), other: batch.some((p) => p.other) };
}

type Apply = (from: Snapshot, step: Step) => Snapshot | undefined;

// Each bit is one group of edits. Try shorter orders first. Different ways of reaching
// the same remaining edits leave exactly the same files and rows.
function plan(parts: Step[], start: Snapshot, apply: Apply) {
  // Bound the search to 4096 states per folder, regardless of the number of files.
  if (parts.length > 12) return;
  const full = (1 << parts.length) - 1;
  const queue = [{ from: start, left: full, steps: [] as Step[] }];
  const seen = new Set<number>();
  for (const { from, left, steps } of queue) {
    for (let take = left; take; take = (take - 1) & left) {
      const rest = left ^ take;
      if (seen.has(rest)) continue;
      const step = join(parts.filter((_, i) => take & (1 << i)));
      const next = apply(from, step);
      if (!next) continue;
      if (!rest) return [...steps, step];
      seen.add(rest);
      queue.push({ from: next, left: rest, steps: [...steps, step] });
    }
  }
}

// Prefixes in different top-level folders cannot match one another. All rewrites are
// one item in the fix, so only the steps containing them have to line up.
function byFolder(parts: Step[], start: Snapshot, apply: Apply) {
  const early: Step[] = [], shared: Step[] = [], late: Step[] = [];
  const folder = (s: Step) => (s.paths[0] ?? s.names[0] ?? PATH_TABLE).split("/", 1)[0];
  for (const group of Map.groupBy(parts, folder).values()) {
    const local = plan(group, start, apply);
    if (!local) return;
    let queue = early;
    for (const step of local) {
      if (step.other) {
        shared.push(step);
        queue = late;
      } else queue.push(step);
    }
  }
  const order = [...early, ...(shared.length ? [join(shared)] : []), ...late];
  let current = start;
  for (const step of order) {
    const next = apply(current, step);
    if (!next) return;
    current = next;
  }
  return order;
}

export function splitFix(
  files: Map<string, Side | undefined>, rows: Rows | undefined, before: Snapshot, after: Snapshot,
  oldSide: (path: string) => Side | undefined,
) {
  const apply: Apply = (from, step) => {
    const next: Snapshot = { files: new Set(from.files), table: from.table };
    for (const path of step.paths) {
      if (after.files.has(path)) next.files.add(path);
      else next.files.delete(path);
    }
    if (step.names.length) {
      next.table = { paths: { ...from.table.paths }, kinds: { ...from.table.kinds } };
      for (const key of ["paths", "kinds"] as const) {
        for (const p of step.names) {
          if (Object.hasOwn(after.table[key], p)) next.table[key][p] = after.table[key][p];
          else delete next.table[key][p];
        }
      }
    }
    // SPEC-5tdj は分類を 0 行にする回を止めるので、その順は案内しない。
    if (losesPaths(from.table.paths, next.table.paths)) return;
    const { unmatchedPrefixes, unclassified } = pathMismatches(next.table.paths, next.table.kinds, [...next.files]);
    if (unmatchedPrefixes.length || unclassified.size) return;
    const prev = from.table === before.table ? oldSide : sideClassifier(prefixesOf(from.table.paths), rows?.inferred);
    const now = next.table === from.table ? prev : sideClassifier(prefixesOf(next.table.paths), rows?.inferred);
    const sides = step.paths.map((path) => {
      if (!rows) return files.get(path);
      return next.files.has(path) ? now(path) : prev(path);
    });
    const delta = rows && (step.names.length || step.other) ? rowChanges(from, next, rows.pure, rows.inferred) : undefined;
    if (!mixed(sides, delta)) return next;
  };

  // Try like changes together first. When the table changes, the side before the edit
  // also matters: a new implementation file may start on the check side.
  const paths = [...files.keys()];
  const deleted = new Set(paths.filter((path) => files.get(path) === "impl" && !after.files.has(path)));
  const named = rows?.named ?? [];
  const added = new Set(rows?.added.map((a) => a.prefix));
  const rewrites = rows?.rewritten ?? [];
  const paired = named.filter((p) => !added.has(p) && deleted.values().some((path) => matchesPrefix(path, p)));
  const coarse: Step[] = [];
  const groupSide = (p: string) => [files.get(p), rows && oldSide(p)].join("/");
  for (const batch of Map.groupBy(paths.filter((p) => !deleted.has(p)), groupSide).values()) {
    const step = { paths: batch, names: [], other: false };
    if (files.get(batch[0]) === "impl") coarse.unshift(step);
    else coarse.push(step);
  }
  const rest = [...named.filter((p) => !paired.includes(p)), ...rewrites];
  if (rows && (rows.other || rest.length)) coarse.push({ paths: [], names: rest, other: rows.other });
  // Prefer deleting implementation files with their obsolete rows, before reclassification.
  if (deleted.size) coarse.push({ paths: [...deleted], names: paired, other: false });
  let steps = plan(coarse, before, apply);
  if (!steps) {
    // File changes with the same operation and matching prefixes move as one.
    const top = (p: string) => p.split("/", 1)[0];
    const prefixes = prefixesOf({ ...before.table.paths, ...before.table.kinds, ...after.table.paths, ...after.table.kinds });
    const group = (p: string) => JSON.stringify([top(p), prefixes.find(([k]) => matchesPrefix(p, k))?.[0],
      before.files.has(p), after.files.has(p), rows?.inferred.has(p), files.get(p)]);
    const fine: Step[] = [];
    for (const batch of Map.groupBy(paths, group).values()) fine.push({ paths: batch, names: [], other: false });
    for (const p of named) fine.push({ paths: [], names: [p], other: false });
    // Search up to 64 states together for a short answer. Split larger searches by folder.
    const separate = fine.length + Number(!!rows?.other) > 6;
    if (rows?.other) {
      const batches = separate && rewrites.length ? Map.groupBy(rewrites, top).values() : [rewrites];
      for (const names of batches) fine.push({ paths: [], names, other: true });
    }
    steps = separate ? byFolder(fine, before, apply) : plan(fine, before, apply);
  }
  if (!steps) return "各回の検査が通る順を確認できません。ledger/paths.cue の行と対象のファイルを見直し、whyline check をもう一度実行してください。";

  const remaining = new Set(paths);
  // A single “other changes” label covers all rewrites and any removals not named separately.
  const other = steps.find((s) => s.other) ?? steps.find((s) =>
    s.names.some((p) => !added.has(p)) && s.paths.some((p) => files.get(p) === "check"));
  const lines = steps.map((s, i) => {
    const items = [...listFiles(s.paths, remaining)];
    for (const p of s.paths) remaining.delete(p);
    for (const p of s.names) if (s !== other || added.has(p)) items.push(`${PATH_TABLE} の「${p}」の行`);
    if (s === other) items.push(`${PATH_TABLE} のほかの変更`);
    return `${i + 1} 回目：${items.join("、")}。`;
  });
  return `${lines.length} 回に分けて、この順で main に入れてください。${lines.join("")}`;
}
