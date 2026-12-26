// REQ-pjre: `whyline route` picks the heaviest review class that any changed path or the size of the diff
// asks for. The size limits and how deletions count are DEC-km0x.
// One test on purpose: while REQ-pjre is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ledger } from "./run.ts";
import { lines, paths, route, type Edits } from "./route.ts";

const binary = new Uint8Array([0, 1, 2, 0]);
const small = { "src/a.ts": "b\n" };
const cases: [string, "read-all" | "read-contract" | "auto-merge", Edits][] = [
  // Which path is touched. The heaviest class wins, whatever else is in the diff.
  ["check", "read-all", { ...small, "rules/x.rq": "b\n" }],
  ["check, classified in another ledger file", "read-all", { "src/auth/x.ts": "b\n" }],
  ["hard", "read-all", { ...small, "mise.toml": "# b\n" }],
  ["unclassified", "read-all", { ...small, "README.md": "b\n" }],
  ["a free file that an acceptance test reads", "read-all", { ...small, "docs/expected.json": "[]\n" }],
  ["an impl file that an acceptance test imports", "auto-merge", { "src/used.ts": "b\n" }],
  ["check beats contract", "read-all", { "rules/x.rq": "b\n", "ledger/more.cue": ledger() }],
  ["contract", "read-contract", { ...small, "ledger/more.cue": ledger() }],
  ["impl", "auto-merge", small],
  ["impl next to free", "auto-merge", { ...small, "docs/note.md": lines(1000), "docs/image.png": binary }],

  // How large the implementation change is.
  ["400 added lines", "auto-merge", { "src/new.ts": lines(400) }],
  ["401 added lines", "read-contract", { "src/new.ts": lines(401) }],
  ["401 added lines in two files", "read-contract", { "src/new.ts": lines(200), "src/more.ts": lines(201) }],
  ["one line within the byte limit", "auto-merge", { "src/new.ts": "a".repeat(31_000) + "\n" }],
  ["one line over the byte limit", "read-contract", { "src/new.ts": "a".repeat(33_000) + "\n" }],
  ["unknown line count", "read-contract", { "src/image.png": binary }],
  ["a submodule", "read-contract", { "src/lib": { commit: "1".repeat(40) } }],
  ["1000 deleted lines", "auto-merge", { "src/b.ts": null }],
  ["5000 deleted lines", "read-contract", { "src/c.ts": null }],
  ["a long line deleted", "auto-merge", { "src/d.ts": null }],
  ["a move", "auto-merge", { "src/b.ts": null, "src/moved/b.ts": lines(1000) }],
  ["a move out of check", "read-all", { "rules/x.rq": null, "src/x.rq": lines(1000) }],

  // What an implementation PR does to the pending marker (REQ-8nye).
  ["the marker removed", "auto-merge", { ...small, "ledger/pending/REQ-0001.cue": null }],
  ["the marker edited", "read-contract", { ...small, "ledger/pending/REQ-0001.cue": ledger() }],

  // The diff cannot make itself lighter by editing paths.cue, but it can make itself heavier.
  ["rules/ reclassified as free", "read-all", { "ledger/paths.cue": paths("free"), "rules/x.rq": "b\n" }],
  ["an unclassified file classified as free", "read-all", { "ledger/paths.cue": paths("check") + 'paths: "README.md": "free"\n', "README.md": "b\n" }],
  ["docs/ reclassified as check", "read-all", { "ledger/paths.cue": paths("check").replace('"free"', '"check"'), "docs/note.md": "b\n" }],
  ["a new directory classified as impl", "read-all", { "ledger/paths.cue": paths("check") + 'paths: "lib/": "impl"\n', "lib/a.ts": "b\n" }],
];

test("whyline route は、差分のパスと大きさから、いちばん重い区分を返す", async () => {
  // Four at a time: each case starts its own process.
  for (let i = 0; i < cases.length; i += 4) {
    await Promise.all(cases.slice(i, i + 4).map(async ([name, expected, edits]) => {
      const run = await route(edits);
      assert.equal(run.status, 0, `${name}: ${run.stderr}`);
      assert.equal(JSON.parse(run.lines[0]).route, expected, `${name}: ${run.lines.join("\n")}`);
    }));
  }
});
