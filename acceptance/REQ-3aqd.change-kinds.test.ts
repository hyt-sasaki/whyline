// REQ-3aqd: `whyline route` also prints which kinds of change the diff touches, read from `kinds` in ledger/paths.cue.
// One test on purpose: while REQ-3aqd is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { TABLE, repo, table, type Rows } from "./path-rows.ts";
import type { Edits } from "./route.ts";
import { ledger, pendingMarker } from "./run.ts";

const KINDS: Rows = { "src/": "product", "src/spec/": "spec", "ledger/": "spec", "rules/x.rq": "product" };
const kinds = (rows: Rows) => ({ [TABLE]: table({}, rows) });
const MARKER = "ledger/pending/REQ-0001.cue";
const src = { "src/a.ts": "2\n" }, spec = { "ledger/more.cue": ledger() }, dev = { "docs/note.md": "2\n" };

const cases: [name: string, expected: string[], edits: Edits][] = [
  ["product", ["product"], src],
  ["spec", ["spec"], spec],
  ["neither", ["development"], dev],
  ["two files of one kind", ["product"], { ...src, "src/b.ts": "1\n" }],
  ["every kind, in a fixed order", ["product", "spec", "development"], { ...dev, ...spec, ...src }],
  ["the longest prefix", ["spec"], { "src/spec/a.md": "2\n" }],
  ["one file, whatever its review class", ["product"], { "rules/x.rq": "2\n" }],
  ["a file next to it", ["development"], { "rules/y.rq": "1\n" }],
  ["a move", ["product", "development"], { "src/a.ts": null, "docs/a.ts": "\n" }],

  // Editing `kinds` is itself a change under ledger/, which is why "spec" is in all of these.
  ["a deleted file counts by the base", ["product", "spec"],
    { "src/a.ts": null, "src/spec/a.md": null, ...kinds({ "ledger/": "spec", "rules/x.rq": "product" }) }],
  ["an added file counts by HEAD", ["product", "spec"], { "lib/a.ts": "1\n", ...kinds({ ...KINDS, "lib/": "product" }) }],
  ["a file whose kind changes counts by both", ["product", "spec", "development"], { ...dev, ...kinds({ ...KINDS, "docs/": "product" }) }],

  ["the marker an implementation removes", ["product"], { ...src, [MARKER]: null }],
  ["the marker edited", ["spec"], { [MARKER]: ledger() }],
];

test("whyline route は、差分が触れた変更の種類を kinds にすべて入れる", async (t) => {
  const kindsOf = async (name: string, edits?: Edits) => {
    const r = repo(t, { ...kinds(KINDS), "src/spec/a.md": "\n", [MARKER]: pendingMarker("REQ-0001") });
    if (edits) r.commit(edits);
    const output = await r.route() as { kinds?: unknown };
    return { name, kinds: output.kinds };
  };
  // Four at a time: each case starts its own process.
  for (let i = 0; i < cases.length; i += 4) {
    await Promise.all(cases.slice(i, i + 4).map(async ([name, expected, edits]) =>
      assert.deepEqual(await kindsOf(name, edits), { name, kinds: expected })));
  }
  assert.deepEqual(await kindsOf("no diff"), { name: "no diff", kinds: [] });
});
