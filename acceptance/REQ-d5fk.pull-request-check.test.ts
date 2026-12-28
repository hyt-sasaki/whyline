// REQ-d5fk: in a repository set up by `whyline init`, a pull request runs the same `mise run check` as a person does,
// and shows the review class only when that check passed.
// Runs the shell steps of the placed workflow in order, with stand-ins for npm and mise. Real GitHub Actions is not called.
// One test on purpose: while REQ-d5fk is pending, every pending test must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { commit, whyline } from "./route.ts";
import { KIT, makeRepo, tempDir } from "./run.ts";
import { checkWorkflow } from "./workflow.ts";

test("PR の検査は mise run check を動かし、通ったときだけレビューの区分を要約に出す", async () => {
  const dir = makeRepo({ "README.md": "# product\n" });
  assert.equal((await whyline(dir, "init")).status, 0);
  const { steps } = checkWorkflow(dir);
  commit(dir, { "ledger/orders.cue": "package ledger\n" });
  const route = await whyline(dir, "route", "--text");
  assert.equal(route.status, 0, route.stderr);

  mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(dir, "node_modules/.bin/whyline"), `#!/bin/sh\nexec "${process.execPath}" "${join(KIT, "src/main.ts")}" "$@"\n`, { mode: 0o755 });
  const temp = tempDir("workflow");
  const log = join(temp, "log");
  const summary = join(temp, "summary");
  writeFileSync(join(temp, "npm"), `#!/bin/sh\necho "npm $*" >> "${log}"\n`, { mode: 0o755 });
  writeFileSync(join(temp, "mise"),
    `#!/bin/sh\nif [ "$1" = exec ]; then shift; [ "$1" = -- ] && shift; exec "$@"; fi\necho "mise $*" >> "${log}"\nexit "$CHECK"\n`, { mode: 0o755 });

  for (const check of [1, 0]) {
    writeFileSync(log, "");
    writeFileSync(summary, "");
    let status: number | null = 0;
    for (const { run } of steps) {
      if (run === undefined) continue;
      const step = spawnSync("bash", ["-e", "-c", run], {
        cwd: dir, encoding: "utf8", timeout: 60_000,
        env: { ...process.env, PATH: temp + delimiter + process.env.PATH, CHECK: String(check), GITHUB_STEP_SUMMARY: summary, RUNNER_TEMP: temp },
      });
      status = step.status;
      if (status !== 0) break; // GitHub skips the later steps, because none of them has a condition of its own (SPEC-80xn).
    }
    assert.equal(status, check, "the job should pass exactly when mise run check passes");
    assert.equal(readFileSync(log, "utf8"), "npm ci\nmise run check\n");
    const shown = readFileSync(summary, "utf8").split("\n").filter((line) => line.trim() !== "");
    if (check === 0) assert.deepEqual(shown.filter((line) => route.lines.includes(line)), route.lines);
    else assert.deepEqual(shown, [], "a pull request that failed the check should not get a review class");
  }
});
