// SPEC-c8zs: a file named in ledger/paths.cue as free is on neither side, even when its name turns up in a task or a test.
// It happened with README.md: a test that writes a README.md in a temp directory made the repository's own one check side.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertClean, violations } from "./run.ts";
import { TABLE, repo, table } from "./path-rows.ts";

const FREE = { "README.md": "free", "docs/guide.md": "free", "fmt.ts": "free" };
const BASE = {
  "mise.toml": `[tasks.fmt]\nrun = "node fmt.ts"\n`,
  "acceptance/REQ-0001.flow.test.ts":
    `import { readFileSync, writeFileSync } from "node:fs";\nwriteFileSync("README.md", "");\nreadFileSync("README.md");\nreadFileSync("docs/guide.md");\nreadFileSync("docs/expected.json");\n`,
  "README.md": "1\n", "fmt.ts": "1\n", "docs/guide.md": "1\n", "docs/expected.json": "1\n",
};

test("a file named as free stays on neither side when a task or a test uses it", async (t) => {
  const named = repo(t, { ...BASE, [TABLE]: table(FREE) });
  named.commit({ "README.md": "2\n", "fmt.ts": "2\n", "docs/guide.md": "2\n", "src/a.ts": "2\n" });
  assertClean(await named.check(), "named files");

  // A free directory says nothing about the one file in it that a test reads.
  const inside = repo(t, { ...BASE, [TABLE]: table(FREE) });
  inside.commit({ "docs/expected.json": "2\n", "src/a.ts": "2\n" });
  const run = await inside.check();
  assert.deepEqual(violations(run).map(({ rule, id }) => [rule, id]), [["SPEC-2cmn", "docs/expected.json"]], run.lines.join("\n"));

  // Naming it check, hard or contract is not affected.
  const checked = repo(t, { ...BASE, [TABLE]: table({ ...FREE, "README.md": "check" }) });
  checked.commit({ "README.md": "2\n", "src/a.ts": "2\n" });
  assert.equal((await checked.check()).status, 1);
});
