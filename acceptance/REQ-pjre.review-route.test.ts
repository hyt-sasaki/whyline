// REQ-pjre: `whyline route` picks the heaviest review class that any changed path or the size of the diff
// asks for. The size limits and how deletions count are DEC-km0x.
// One test on purpose: while REQ-pjre is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { repo } from "./path-rows.ts";
import { ledger } from "./run.ts";
import { lines, paths, route, whyline, type Edits } from "./route.ts";

const binary = new Uint8Array([0, 1, 2, 0]);
const small = { "src/a.ts": "b\n" };
type Case = [name: string, expected: "read-all" | "read-contract" | "auto-merge", edits: Edits, reasons?: string[]];

// Each read-all path must have its own reason. One winner must not hide a missing one.
function readAll(also: Edits, files: Edits): Case {
  const names = Object.keys(files);
  return [names.join(", "), "read-all", { ...also, ...files }, names];
}

const byPath: Case[] = [
  readAll(small, {
    "rules/x.rq": "b\n", // check
    "src/auth/x.ts": "b\n", // check in another ledger file
    "mise.toml": "# b\n", // hard
    "README.md": "b\n", // unclassified
    "docs/expected.json": "[]\n", // free, but read by an acceptance test
  }),
  ["an impl file that an acceptance test imports", "auto-merge", { "src/used.ts": "b\n" }],
  ["check beats contract", "read-all", { "rules/x.rq": "b\n", "ledger/more.cue": ledger() }],
  ["contract", "read-contract", { ...small, "ledger/more.cue": ledger() }],
  ["impl", "auto-merge", small],
  ["impl next to free", "auto-merge", { ...small, "docs/note.md": lines(1000), "docs/image.png": binary }],

  // What an implementation PR does to the pending marker (REQ-8nye).
  ["the marker removed", "auto-merge", { ...small, "ledger/pending/REQ-0001.cue": null }],
  ["the marker edited", "read-contract", { ...small, "ledger/pending/REQ-0001.cue": ledger() }],

  // The diff cannot make itself lighter by editing paths.cue, but it can make itself heavier.
  readAll({
    "ledger/paths.cue": paths("free").replace('"docs/": "free"', '"docs/": "check"')
      + 'paths: "README.md": "free"\npaths: "lib/": "impl"\n',
  }, {
    "rules/x.rq": "b\n", // check to free
    "README.md": "b\n", // unclassified to free
    "docs/note.md": "b\n", // free to check
    "lib/a.ts": "b\n", // new implementation directory
  }),
];

// Size is a total for the diff. Keep a separate result for each limit, deletion and move.
const bySize: Case[] = [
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
];

async function checkRoute([name, expected, edits, reasons]: Case, r?: ReturnType<typeof repo>) {
  try {
    if (r) r.commit(edits);
    const run = r ? await whyline(r.dir, "route") : await route(edits);
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.lines[0]) as { route: string; reasons: string[] };
    assert.equal(result.route, expected, run.lines.join("\n"));
    for (const path of reasons ?? []) {
      // Adding a row also mentions its path in a reason starting with ledger/paths.cue.
      assert.ok(result.reasons?.some((text) => text.startsWith(path + " ")), `missing reason for ${path}: ${run.lines[0]}`);
    }
    if (r) r.git("reset", "-q", "--hard", "origin/main");
  } catch (error) {
    throw new Error(`${name}: ${String(error)}`, { cause: error });
  }
}

test("whyline route は、差分のパスと大きさから、いちばん重い区分を返す", async (t) => {
  const paths = byPath.values();
  const sizes = bySize.values();
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (const item of paths) await checkRoute(item);

    // Only the path cases need a test file whose imports and reads must be scanned.
    const r = repo(t, {
      "mise.toml": "", "rules/x.rq": lines(1000),
      "src/b.ts": lines(1000), "src/c.ts": lines(5000), "src/d.ts": "a".repeat(100_000) + "\n",
    });
    for (const item of sizes) await checkRoute(item, r);
  }));
});
