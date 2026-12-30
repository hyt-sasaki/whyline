// SPEC-c7ht: in a repository set up by `whyline init`, `mise run ci` runs the same `mise run check` as a person does,
// and prints the review class only when that check passed. No Git hosting service is involved.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { commit, whyline } from "./route.ts";
import { GOAL, GROUP, KIT, ledger, makeRepo, REQ } from "./run.ts";

test("mise run ci は検査を動かし、通ったときだけレビューの区分を標準出力に出す", async () => {
  const dir = makeRepo({ ".gitignore": "node_modules/\n" });
  assert.equal((await whyline(dir, "init")).status, 0);
  mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(dir, "node_modules/.bin/whyline"), `#!/bin/sh\nexec "${process.execPath}" "${join(KIT, "src/main.ts")}" "$@"\n`, { mode: 0o755 });
  const ci = () => spawnSync("mise", ["run", "ci"], {
    cwd: dir, encoding: "utf8", timeout: 60_000,
    env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: [dir, process.env.MISE_TRUSTED_CONFIG_PATHS].filter(Boolean).join(delimiter) },
  });
  const acceptance = (sum: number) => ({ "acceptance/REQ-0001.sum.test.ts":
    `import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("sum", () => { assert.equal(1 + 1, ${sum}); });\n` });

  commit(dir, { "ledger/more.cue": ledger(GOAL, GROUP, REQ.replace("manual", "test")), ...acceptance(2) });
  const passed = ci();
  assert.equal(passed.status, 0, passed.stderr);
  const route = await whyline(dir, "route", "--text");
  assert.deepEqual(passed.stdout.split("\n").filter((line) => line.trim() !== ""), route.lines);

  // In each change only one part fails, so running a part of `mise run check` is not enough.
  for (const [files, reason] of [
    [acceptance(3), "REQ-0001.sum.test.ts"],
    [{ ...acceptance(2), "ledger/other.cue": ledger(REQ.replace("0001", "0009").replace("manual", "test")) }, "REQ-0009"],
  ] as [Record<string, string>, string][]) {
    commit(dir, files);
    const failed = ci();
    assert.notEqual(failed.status, 0, reason);
    assert.equal(failed.stdout, "", "a change that failed the check should not get a review class");
    assert.ok(failed.stderr.includes(reason), "the reason should stay in the log");
  }
});
