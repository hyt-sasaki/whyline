// REQ-695g: the fix of a REQ-2cmn violation says how to split the diff. "Check side first" is not enough: a row for a
// directory inside the check side has to come after its files (REQ-8x8h), and 5 of 15 diffs failed on the way.
// The test follows the fix by its words alone, so these words are the contract:
//   「1 回目：A、B。2 回目：C。」 A path is written as it is, and a long step may say 「packages/ の下の 12 件」.
//   A row that is added or removed is 「ledger/paths.cue の「packages/」の行」. 「ledger/paths.cue のほかの変更」 is every row
//   changed or removed that no step names on its own.
//   A changed file that no step names may go into any of them; the test puts it last.
import assert from "node:assert/strict";
import { test } from "node:test";
import { violations } from "./run.ts";
import { ROWS, TABLE, repo, table } from "./path-rows.ts";

const src = { "src/a.ts": "2\n" };
type Rows = Record<string, string | null>;
type Case = [name: string, base: { rows?: Rows; files?: Record<string, string> }, rows: Rows, files: Record<string, string | null>];
const CASES: Case[] = [
  ["a setting and the implementation", {}, { "tsconfig.json": "hard" }, { "tsconfig.json": "{}\n", ...src }],
  ["a rule, a README and a new implementation directory", {}, { "packages/": "impl", "README.md": "free" },
    { "README.md": "1\n", "packages/a.ts": "1\n", "rules/x.rq": "2\n", ...src }],
  ["an implementation directory inside the check side", {}, { "rules/lib/": "impl" }, { "rules/lib/a.ts": "1\n" }],
  ["the same with a rule and more implementation", {}, { "rules/lib/": "impl" }, { "rules/lib/a.ts": "1\n", "rules/x.rq": "2\n", ...src }],
  ["a check directory inside the implementation", {}, { "src/rules/": "check" }, { "src/rules/a.rq": "1\n", ...src }],
  ["an implementation directory inside a free one, and a rule", {}, { "docs/site/": "impl" }, { "docs/site/a.ts": "1\n", "rules/x.rq": "2\n" }],
  ["a free directory inside the implementation", {}, { "src/gen/": "free" }, { "src/gen/a.ts": "1\n", ...src, "rules/x.rq": "2\n" }],
  ["a row that changes, and its files", {}, { "docs/": "impl" }, { "docs/note.md": "2\n" }],
  ["files that had no class", { files: { "lib/a.ts": "1\n" } }, { "lib/": "impl" }, { "lib/a.ts": "2\n" }],
  ["a check directory renamed", { rows: { "src/t/": "check" }, files: { "src/t/a.rq": "1\n" } }, { "src/t/": null, "src/u/": "check" },
    { "src/t/a.rq": null, "src/u/a.rq": "1\n", ...src }],
  // The last file under a row and the row go in together: the row alone matches nothing, and the file alone has no class.
  ["the last implementation file under a row, and a rule",
    { rows: { "packages/old/": "impl", "packages/rules/": "check" }, files: { "packages/old/a.ts": "1\n", "packages/rules/r.rq": "1\n" } },
    { "packages/old/": null }, { "packages/old/a.ts": null, "packages/rules/r.rq": "2\n" }],
  ["a check directory removed with the implementation directory inside it, and another row that changes",
    { rows: { "dev/": "check", "dev/kit/": "impl" }, files: { "dev/a.ts": "1\n", "dev/kit/b.ts": "1\n" } },
    { "dev/": null, "dev/kit/": null, "docs/": "contract" }, { "dev/a.ts": null, "dev/kit/b.ts": null }],
  // A deleted file counts by its class before the change, so it goes before the row that makes the rest check side.
  ["an implementation directory that becomes check side while a file in it goes",
    { rows: { "packages/": "impl" }, files: { "packages/a.ts": "1\n", "packages/b.ts": "1\n" } },
    { "packages/": "check" }, { "packages/a.ts": null, ...src }],
  // Rows and files that only pass together in one step, whichever of the two comes first.
  ["a row that widens to the directory above", { rows: { "packages/a/": "impl" }, files: { "packages/a/s.ts": "1\n" } },
    { "packages/a/": null, "packages/": "impl" }, { "packages/a/s.ts": "2\n", "rules/x.rq": "2\n" }],
  ["the first files under nested rows", { rows: { "packages/": "check", "packages/a/": "impl" } }, {},
    { "packages/x.ts": "1\n", "packages/a/s.ts": "1\n" }],
  ["a row removed while the file under it is replaced", { rows: { "src/gate/": "impl" }, files: { "src/gate/g.ts": "1\n" } },
    { "src/gate/": null }, { "src/gate/g.ts": null, "src/gate/x/h.ts": "1\n", "rules/x.rq": "2\n" }],
  ["a rule, a test and the implementation", {}, {}, { "rules/x.rq": "2\n", "acceptance/helper.ts": "2\n", ...src }],
  ["6 rules and the implementation", {}, {},
    { ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`rules/r${i}.rq`, "1\n"])), ...src }],
  ["a rule and 12 implementation files", {}, { "packages/": "impl" },
    { ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`packages/f${i}.ts`, "1\n"])), "rules/x.rq": "2\n" }],
];

test("following the fix of a mixed diff passes at every step and ends at the same diff", async (t) => {
  await Promise.all(CASES.map(async ([name, base, rows, files]) => {
    const from: Rows = { ...ROWS, ...base.rows };
    const to: Rows = { ...from, ...rows };
    const r = repo(t, { [TABLE]: table(from), ...base.files });
    r.commit({ ...files, ...(Object.keys(rows).length ? { [TABLE]: table(to) } : {}) });
    const fix = violations(await r.check()).find(({ rule }) => rule === "REQ-2cmn")?.fix;
    assert.ok(fix, `${name}: no violation`);
    assert.ok(/main.*に入れ/.test(fix) && !/PR|プルリク/.test(fix), fix);
    const steps = [...fix.matchAll(/(\d+) 回目：(.*?)。/g)].map(([, n, items], i) => {
      assert.equal(Number(n), i + 1, fix);
      return items.split("、");
    });
    assert.ok(steps.length > 1, `${name}: ${fix}`);

    r.git("reset", "-q", "--hard", "origin/main");
    const now: Rows = { ...from };
    const left = new Set(Object.keys(files));
    const named = new Set(steps.flat().flatMap((item) => item.match(/^ledger\/paths\.cue の「(.+)」の行$/)?.[1] ?? []));
    for (const [i, items] of steps.entries()) {
      const taken = new Set<string>();
      for (const item of items) {
        const row = item.match(/^ledger\/paths\.cue の「(.+)」の行$/)?.[1];
        const under = item.match(/^(\S+\/) の下の (\d+) 件$/);
        if (row) {
          assert.ok(row in rows && (rows[row] === null || !(row in from)), `${name}: 「${row}」 is not a row that is added or removed: ${fix}`);
          now[row] = rows[row];
        } else if (item === "ledger/paths.cue のほかの変更") {
          for (const [prefix, value] of Object.entries(rows)) if (prefix in from && !named.has(prefix)) now[prefix] = value;
        } else if (under) {
          const inside = [...left].filter((path) => path.startsWith(under[1]));
          assert.equal(inside.length, Number(under[2]), `${name}: ${fix}`);
          for (const path of inside) taken.add(path);
        } else {
          assert.ok(left.has(item), `${name}: ${item} is not left to add: ${fix}`);
          taken.add(item);
        }
        for (const path of taken) left.delete(path);
      }
      if (i === steps.length - 1) for (const path of left) taken.add(path);
      r.commit({ ...Object.fromEntries([...taken].map((path) => [path, files[path]])), [TABLE]: table(now) });
      const run = await r.check();
      assert.equal(run.status, 0, `${name}, step ${i + 1}: ${run.lines.join("\n")}\n${fix}`);
      r.land();
    }
    // Written in the same order, the tables are equal only when every row arrived.
    assert.equal(table(Object.fromEntries(Object.keys(to).map((prefix) => [prefix, now[prefix] ?? null]))), table(to), `${name}: ${fix}`);
  }));
});
