// REQ-y9eb: a row for a new place, and the removal of a row for a place that is gone, may go in with the implementation.
// Every other edit of ledger/paths.cue still counts as check side, so nobody makes an existing check lighter on the way.
// One test on purpose: while REQ-y9eb is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertClean, violations } from "./run.ts";
import type { Edits } from "./route.ts";
import { TABLE, repo, table } from "./path-rows.ts";

const src = { "src/a.ts": "2\n" };
const LINT = `[tasks.lint]\nrun = "node tools/lint.ts"\n`;

test("rows for new and removed places go in with the implementation, and no other row does", async (t) => {
  const allowed: [name: string, base: Record<string, string>, change: Edits][] = [
    ["a new implementation directory and a new README", {},
      { [TABLE]: table({ "packages/": "impl", "README.md": "free" }, { "packages/": "product" }), "packages/a.ts": "1\n", "README.md": "1\n", ...src }],
    ["src/ moves to packages/, and its row too", {},
      { [TABLE]: table({ "src/": null, "packages/": "impl" }), "src/a.ts": null, "packages/a.ts": "1\n" }],
    ["an implementation directory inside a free one", {},
      { [TABLE]: table({ "docs/site/": "impl" }), "docs/site/a.ts": "1\n", ...src }],
    ["a wider row around a directory that is already checked",
      { [TABLE]: table({ "packages/rules/": "check" }), "packages/rules/r.rq": "1\n" },
      { [TABLE]: table({ "packages/rules/": "check", "packages/": "impl" }), "packages/a.ts": "1\n", ...src }],
    // A false class for a new place is not found here. The review route makes a person read it.
    ["a check in a new place called implementation", {},
      { [TABLE]: table({ "checks/": "impl" }), "checks/a.ts": "1\n", ...src }],
  ];
  await Promise.all(allowed.map(async ([name, base, change]) => {
    const r = repo(t, base);
    r.commit(change);
    const [checked, { route, reasons }] = [await r.check(), await r.route()];
    assertClean(checked, name);
    assert.equal(route, "read-all", name);
    // The reader sees the new classes before anything else.
    const added = [...(change[TABLE] as string).matchAll(/^paths: "(.*?)": "(.*?)"$/gm)]
      .filter(([row]) => !(base[TABLE] ?? table()).includes(row));
    const first = reasons.slice(0, added.length);
    for (const [, prefix, value] of added) {
      assert.ok(first.some((text) => text.includes(prefix) && text.includes(value)), `${name}: ${reasons.join("\n")}`);
    }
  }));

  const rejected: [name: string, base: Record<string, string>, change: Edits][] = [
    ["a lighter class inside the check side", {}, { [TABLE]: table({ "rules/x/": "impl" }), "rules/x/a": "1\n", ...src }],
    ["a free class inside the contract", {}, { [TABLE]: table({ "acceptance/x/": "free" }), "acceptance/x/a": "1\n", ...src }],
    ["a check that exists called free", {}, { [TABLE]: table({ "rules/x.rq": "free" }), "rules/x.rq": "2\n", ...src }],
    ["a new row next to a changed one", {}, { [TABLE]: table({ "packages/": "impl", "rules/": "free" }), "packages/a.ts": "1\n", ...src }],
    ["a check removed with its row", {}, { [TABLE]: table({ "rules/": null }), "rules/x.rq": null, ...src }],
    ["a check moved to a new free place", {}, { [TABLE]: table({ "rules2/": "free" }), "rules/x.rq": null, "rules2/x.rq": "\n", ...src }],
    ["a row removed while its files stay", { [TABLE]: table({ "src/auth/": "check" }), "src/auth/b.ts": "1\n" }, { [TABLE]: table(), ...src }],
    ["the same when nothing changes sides", { [TABLE]: table({ "src/x/": "impl" }), "src/x/b.ts": "1\n" }, { [TABLE]: table(), ...src }],
    ["a class for files that had none", { "lib/gate.ts": "1\n" }, { [TABLE]: table({ "lib/": "free" }), "lib/gate.ts": "2\n", ...src }],
    ["a change kind for a place that exists", {}, { [TABLE]: table({ "packages/": "impl" }, { "src/": "product" }), "packages/a.ts": "1\n" }],
    ["a pending marker in the table", {}, { [TABLE]: table({ "packages/": "impl" }) + `pending: "REQ-0001": true\n`, "packages/a.ts": "1\n" }],
    ["a row in another ledger file", {}, { "ledger/more.cue": `package ledger\npaths: "packages/": "impl"\n`, "packages/a.ts": "1\n" }],
    ["a new check, its task and the implementation", {},
      { [TABLE]: table({ "tools/": "impl" }), "tools/lint.ts": "1\n", "mise.toml": LINT, ...src }],
  ];
  await Promise.all(rejected.map(async ([name, base, change]) => {
    const r = repo(t, base);
    r.commit(change);
    const run = await r.check();
    assert.equal(run.status, 1, `${name}: ${run.stderr}`);
    assert.equal(violations(run).filter(({ rule }) => rule === "REQ-2cmn").length, 1, `${name}: ${run.lines.join("\n")}`);
  }));
});
