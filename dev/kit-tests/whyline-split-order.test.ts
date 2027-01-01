// REQ-695g: replay the words a user sees, including intermediate commits. No Git, CUE or subprocess per case.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathMismatches } from "../../src/kernel/changes.ts";
import { rowChanges, splitFix } from "../../src/kernel/path-rows.ts";
import { PATH_TABLE, type PathTable, prefixesOf, sideClassifier } from "../../src/kernel/paths.ts";

type Tree = { rows: PathTable["paths"]; files: Record<string, string> };
const fixed = { "ledger/": "contract", [PATH_TABLE]: "check", "src/": "impl", "rules/": "check" } as const;
const snapshot = (tree: Tree) => ({
  table: { paths: tree.rows, kinds: {} },
  files: new Set(["ledger/ledger.cue", PATH_TABLE, ...Object.keys(tree.files)]),
});
const keys = (a: Record<string, string>, b: Record<string, string>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((p) => a[p] !== b[p]);

function valid(tree: Tree) {
  const { unmatchedPrefixes, unclassified } = pathMismatches(tree.rows, {}, [...snapshot(tree).files]);
  return !unmatchedPrefixes.length && !unclassified.size;
}

function diff(a: Tree, b: Tree) {
  const before = snapshot(a);
  const after = snapshot(b);
  const rows = keys(a.rows, b.rows).length ? rowChanges(before, after, true, new Set<string>()) : undefined;
  const old = sideClassifier(prefixesOf(a.rows));
  const now = sideClassifier(prefixesOf(b.rows));
  const sides = new Map(keys(a.files, b.files).sort().map((p) => [p, after.files.has(p) ? now(p) : old(p)]));
  const all = new Set(sides.values());
  if (rows && !rows.exempt) all.add("check");
  return { before, after, rows, old, sides, mixed: all.has("check") && all.has("impl") };
}

function follow(a: Tree, b: Tree, fix: string, left: Set<string>) {
  const steps = [...fix.matchAll(/(\d+) 回目：(.*?)。/g)];
  if (steps.length < 2) return false;
  const named = new Set([...fix.matchAll(/の「(.+?)」の行/g)].map((m) => m[1]));
  let current = a;
  for (const [i, [, n, items]] of steps.entries()) {
    if (Number(n) !== i + 1) return false;
    const next = { rows: { ...current.rows }, files: { ...current.files } };
    const setRow = (p: string) => {
      if (p in b.rows) next.rows[p] = b.rows[p];
      else delete next.rows[p];
    };
    for (const item of items.split("、")) {
      const row = item.match(/^ledger\/paths\.cue の「(.+)」の行$/)?.[1];
      const group = item.match(/^(\S+\/) の下の (\d+) 件$/);
      if (row) setRow(row);
      else if (item === PATH_TABLE + " のほかの変更") {
        for (const p of keys(a.rows, b.rows)) if (p in a.rows && !named.has(p)) setRow(p);
      } else {
        const paths = group ? [...left].filter((p) => p.startsWith(group[1])) : [item];
        if (group && paths.length !== Number(group[2])) return false;
        for (const p of paths) {
          if (!left.delete(p)) return false;
          if (p in b.files) next.files[p] = b.files[p];
          else delete next.files[p];
        }
      }
    }
    if (!valid(next) || diff(current, next).mixed) return false;
    current = next;
  }
  return !left.size && !keys(current.rows, b.rows).length && !keys(current.files, b.files).length;
}

test("every mixed change of two rows, their files, a rule and an implementation has a working split", (t) => {
  const classes = [undefined, "check", "impl", "free"] as const;
  const tables = classes.flatMap((parent) => classes.map((child) => ({
    ...fixed, ...(parent && { "p/": parent }), ...(child && { "p/a/": child }),
  })));
  // Absent, added, unchanged, modified, removed. Each character is the content on one side.
  const changes = ["--", "-n", "oo", "om", "o-"];
  let mixed = 0;
  let missing = 0;
  let stopped = 0;
  let first = "";
  for (const from of tables) for (const to of tables) {
    for (const x of changes) for (const y of changes) for (const src of ["oo", "om"]) for (const rule of ["oo", "om"]) {
      const tree = (rows: Tree["rows"], i: number): Tree => ({
        rows,
        files: { ...(x[i] !== "-" && { "p/x": x[i] }), ...(y[i] !== "-" && { "p/a/y": y[i] }),
          "src/s": src[i], "rules/r": rule[i] },
      });
      const a = tree(from, 0);
      const b = tree(to, 1);
      // Select valid endpoints with only SPEC-2cmn before asking for a fix.
      if (!valid(a) || !valid(b)) continue;
      const d = diff(a, b);
      if (!d.mixed) continue;
      mixed++;
      const fix = splitFix(d.sides, d.rows, d.before, d.after, d.old);
      if (!fix || !fix.includes("1 回目：")) {
        missing++;
        first ||= JSON.stringify({ a, b, fix });
      } else if (!follow(a, b, fix, new Set(d.sides.keys()))) {
        stopped++;
        first ||= JSON.stringify({ a, b, fix });
      }
    }
  }
  t.diagnostic(`${mixed} mixed, ${missing} missing, ${stopped} stopped`);
  assert.deepEqual({ mixed, missing, stopped }, { mixed: 8005, missing: 0, stopped: 0 }, first);
});

test("all nested folders can land as checks before their new implementation rows", () => {
  const a: Tree = { rows: fixed, files: { "src/s": "o", "rules/r": "o" } };
  const b: Tree = { rows: { ...fixed }, files: { "src/s": "m", "rules/r": "m" } };
  for (let i = 0; i < 19; i++) {
    b.rows[`rules/lib${i}/`] = "impl";
    b.files[`rules/lib${i}/s`] = "n";
  }
  const d = diff(a, b);
  assert.ok(d.mixed);
  const fix = splitFix(d.sides, d.rows, d.before, d.after, d.old);
  assert.ok(follow(a, b, fix, new Set(d.sides.keys())), fix);
});

test("do not recommend an invalid order when both retained sibling rows need their only file", () => {
  const rows = { ...fixed, "p/app/": "impl", "p/test/": "check" } as const;
  const a: Tree = { rows, files: { "p/app/a": "o", "p/test/t": "o" } };
  const b: Tree = { rows, files: {} };
  assert.ok(valid(a) && valid(b));
  for (const path of Object.keys(a.files)) assert.ok(!valid({ rows, files: { [path]: "o" } }));
  const d = diff(a, b);
  assert.ok(d.mixed);
  const fix = splitFix(d.sides, d.rows, d.before, d.after, d.old);
  assert.doesNotMatch(fix, /回目/);
  assert.match(fix, /ledger\/paths\.cue.*whyline check/);
});

test("分類のファイルと、分類していたファイルを一緒に消したときは、分類を 0 行にする回を案内しない", () => {
  const before = snapshot({ rows: { "ledger/": "contract", "src/": "impl" }, files: { "src/a": "o" } });
  const after = { table: { paths: {}, kinds: {} }, files: new Set(["ledger/ledger.cue"]) };
  const old = sideClassifier(prefixesOf(before.table.paths));
  const fix = splitFix(new Map([["src/a", "impl"]]), rowChanges(before, after, false, new Set()), before, after, old);
  assert.doesNotMatch(fix, /回目/);
  assert.match(fix, /ledger\/paths\.cue.*whyline check/);
});
