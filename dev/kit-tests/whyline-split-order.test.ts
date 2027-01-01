// REQ-695g: replay the words a user sees, including intermediate commits. No Git, CUE or subprocess per case.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathMismatches } from "../../src/kernel/changes.ts";
import { onlyRowEdits, rowChanges, splitFix } from "../../src/kernel/path-rows.ts";
import { PATH_TABLE, type PathTable, prefixesOf, sideClassifier } from "../../src/kernel/paths.ts";

type Tree = { rows: PathTable["paths"]; files: Record<string, string> };
const fixed = { "ledger/": "contract", [PATH_TABLE]: "check", "src/": "impl", "rules/": "check" } as const;
const snapshot = (tree: Tree) => ({
  table: { paths: tree.rows, kinds: {}, reads: {} },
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
  const after = { table: { paths: {}, kinds: {}, reads: {} }, files: new Set(["ledger/ledger.cue"]) };
  const old = sideClassifier(prefixesOf(before.table.paths));
  const fix = splitFix(new Map([["src/a", "impl"]]), rowChanges(before, after, false, new Set()), before, after, old);
  assert.doesNotMatch(fix, /回目/);
  assert.match(fix, /ledger\/paths\.cue.*whyline check/);
});

test("ledger/paths.cue は、行の足し引きのほかに何か変わると、行だけの変更とみなさない", () => {
  const edits = (before: string, after: string, rows: PathTable["paths"] = { "pkg/": "impl" }, kinds = {}, reads = {}) => {
    const old: PathTable["paths"] = { "src/": "impl", "docs/": "free" };
    return onlyRowEdits({ text: "package ledger\n" + before, table: { paths: old, kinds: {}, reads: {} } },
      { text: "package ledger\n" + after, table: { paths: { ...old, ...rows }, kinds, reads } });
  };
  const start = 'paths: {\n\t"src/": "impl"\n\t"docs/": "free"\n}\n';
  const added = 'paths: {\n\t// 分類\n\t"src/":  "impl"\n\t"pkg/":  "impl" // 新しい\n\t"docs/": "free"\n}\n';
  for (const [name, before, after] of [
    ["並びとコメントをそろえ直す", start, added],
    ["1 行ずつ書く", start, start + 'paths: "pkg/": "impl"\n'], ["引用符を付けない", start, start + 'paths: pkg: "impl"\n'],
    ["{} の中に続けて書く", 'paths: {"src/": "impl", "docs/": "free"}\n', 'paths: {"src/": "impl", "docs/": "free", "pkg/": "impl"}\n'],
  ]) assert.ok(edits(before, after, { "pkg/": "impl", pkg: "impl" }), name);
  assert.ok(edits(start, start + 'kinds: {\n\t"pkg/": "product"\n}\n', {}, { "pkg/": "product" }), "変更の種類");
  assert.ok(edits(start, start + 'reads: "pkg/": "drift"\n', {}, {}, { "pkg/": "drift" }), "読み方");

  const rule = '#Req: {statement: !~"TODO", ...}\n';
  for (const [name, before, after] of [
    ["制約を消す", start + rule, added], ["制約を緩める", start + rule, added + "#Req: {...}\n"],
    ["隠れた値", start, added + "_h: 1\n"], ["省ける項目", start, added + "nodes?: {}\n"],
    ["条件", start, added + "if false {nodes: a: 1}\n"], ["ほかの種類の項目", start, added + 'pending: "REQ-0001": true\n'],
    ["行の値の書き方", start, start + 'paths: "pkg/": "impl" | "impl"\n'], ["paths のあとの式", 'paths: {"src/": "impl"} & #A\n#A: {...}\n#B: {...}\n', 'paths: {"src/": "impl"} & #B\n#A: {...}\n#B: {...}\n'],
    ["もとからある、ほかの種類の項目", start + "nodes: {}\n", added + "nodes: {}\n"],
    ["行の並べ替え", start, 'paths: {\n\t"docs/": "free"\n\t"src/": "impl"\n\t"pkg/": "impl"\n}\n'],
    ["同じ行に続けた項目を分ける", start + "a?: 1 |\n-2\n", added + "a?: 1\n-2\n"],
    ["別の場所の空の paths", start + "#D: {paths: {}}\n", added + "#D: {}\n"],
    ["足した行と同じ文字の、別の場所の行", start, added + '#D: {paths: {"pkg/": "impl"}}\n'],
    ["文字列に埋め込んだ式の空白", start + '#D: "\\("a  b")"\n', added + '#D: "\\("a b")"\n'],
  ]) assert.ok(!edits(before, after), name);

  // 文字列の中は、空白や記号が 1 つ違うだけでも別の制約になる。
  for (const [old, now] of [
    ['"^A{2}$"', '"^A{2,}$"'], ['"a  b"', '"a b"'], ['"a { b"', '"a{b"'], ['"a\\"  b"', '"a\\" b"'], ["'a  b'", "'a b'"], ['#"a"  b"#', '#"a" b"#'],
    ['"""\n\ta\n\t// b\n\tc\n\t"""', '"""\n\ta\n\tc\n\t"""'], ['"""\n\ta"  b\n\t"""', '"""\n\ta" b\n\t"""'],
    ["'''\n\ta\n\n\tb\n\t'''", "'''\n\ta\n\tb\n\t'''"], ["'''\n\ta'  b\n\t'''", "'''\n\ta' b\n\t'''"],
  ]) assert.ok(!edits(`${start}#Req: {statement: =~${old}, ...}\n`, `${added}#Req: {statement: =~${now}, ...}\n`), old);
  const kept = '#Req: {statement: !~"TODO//{}", ...} // 理由\n';
  assert.ok(edits(start + kept, added + kept.replace("理由", "別の理由")), "変えていない制約と、そのコメント");
  const spread = '#Req: {\n\tstatement: !~"TODO"\n\t...\n}\n';
  assert.ok(edits(start + spread, added + spread.replace("\t...", "\n\t// 理由\n\t...")), "制約の中の空の行とコメント");
});

test("分類の行が ledger/ の別のファイルにあれば、そのファイルを入れる回で行が変わるとみなし、ledger/paths.cue の行とは案内しない", () => {
  const more = "ledger/more.cue";
  const table = (paths: PathTable["paths"]): PathTable => ({ paths, kinds: {}, reads: {} });
  const split = (a: Tree, b: Tree, own: { before: PathTable; after: PathTable }, rows = false) => {
    const [before, after] = [a, b].map((tree) => ({ ...snapshot(tree), files: new Set([...snapshot(tree).files, more]) }));
    const old = sideClassifier(prefixesOf(a.rows));
    const now = sideClassifier(prefixesOf(b.rows));
    const sides = new Map([more, ...keys(a.files, b.files)].map((p) => [p, after.files.has(p) ? now(p) : old(p)]));
    return splitFix(sides, rows ? rowChanges(before, after, true, new Set()) : undefined, before, after, old, new Map([[more, own]]), new Set());
  };
  const moved = { before: table({ "packages/": "impl" }), after: table({ "lib/": "impl" }) };
  assert.match(split({ rows: { ...fixed, "packages/": "impl" }, files: { "packages/a": "o" } },
    { rows: { ...fixed, "lib/": "impl" }, files: { "lib/a": "n" } }, moved),
  /^3 回.*1 回目：packages\/a。2 回目：ledger\/more\.cue。3 回目：lib\/a。$/);

  const a: Tree = { rows: { ...fixed, "docs/": "free" }, files: { "docs/n": "o" } };
  const b: Tree = { rows: { ...a.rows, "docs/site/": "impl", "lib/": "impl" }, files: { ...a.files, "docs/site/a": "n", "lib/a": "n" } };
  const fix = split(a, b, { before: table({}), after: table({ "docs/site/": "impl" }) }, true);
  assert.match(fix, /ledger\/paths\.cue の「lib\/」の行/);
  assert.doesNotMatch(fix, /の「docs\/site\/」の行|ほかの変更/);

  // 行が入る前の rules/lib/ は検査側なので、src/ と同じ回には入れられない。
  assert.match(split({ rows: fixed, files: { "src/s": "o" } },
    { rows: { ...fixed, "rules/lib/": "impl" }, files: { "src/s": "m", "rules/lib/s": "n" } }, { before: table({}), after: table({ "rules/lib/": "impl" }) }),
  /1 回目：ledger\/more\.cue。2 回目：src\/s、rules\/lib\/s。$/);

  // lib/ の行が実装に変わる前は、lib/a を実装の変更と一緒に入れられない。
  assert.match(split({ rows: { ...fixed, "lib/": "check" }, files: { "src/s": "o", "src/t": "o", "lib/a": "o" } },
    { rows: { ...fixed, "lib/": "impl" }, files: { "src/t": "o", "lib/a": "m" } }, { before: table({ "lib/": "check" }), after: table({ "lib/": "impl" }) }),
  /1 回目：ledger\/more\.cue。2 回目：lib\/a、src\/s。$/);

  // 同じ行が ledger/paths.cue にもあると、そのファイルの行を消しても分類は残るので、順番を示さない。
  const twice: PathTable["paths"] = { ...fixed, "src/x/": "impl" };
  assert.doesNotMatch(split({ rows: twice, files: { "src/x/a": "o" } }, { rows: twice, files: { "src/x/a": "m" } },
    { before: table({ "src/x/": "impl" }), after: table({}) }), /回目/);
});
