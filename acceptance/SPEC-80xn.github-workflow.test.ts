// SPEC-80xn: the workflow that `whyline init` places for GitHub only reads, runs on pull_request alone, pins every action,
// and adds what `mise run ci` prints to the summary. What `mise run ci` does is SPEC-c7ht.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { whyline } from "./route.ts";
import { makeRepo, tempDir } from "../test-support/run.ts";
import { checkWorkflow } from "./workflow.ts";

test("置かれた check.yml は、読み取りだけの権限で、固定した action と npm ci のあとに mise run ci を動かす", async () => {
  const dir = makeRepo({ "README.md": "# product\n" });
  assert.equal((await whyline(dir, "init")).status, 0);
  const { workflow, job, steps } = checkWorkflow(dir);

  assert.deepEqual(workflow.on === "pull_request" ? { pull_request: null } : workflow.on, { pull_request: null });
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.deepEqual(job.permissions ?? workflow.permissions, { contents: "read" });
  for (const { uses } of steps) if (uses) assert.match(uses, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
  const checkout = steps.find(({ uses }) => uses?.startsWith("actions/checkout@"));
  assert.equal(checkout?.with?.["fetch-depth"], 0);
  for (const place of [job, ...steps]) {
    assert.deepEqual(["if", "continue-on-error"].filter((key) => key in place), [], JSON.stringify(place));
  }

  const temp = tempDir("workflow");
  const log = join(temp, "log");
  const summary = join(temp, "summary");
  for (const name of ["npm", "mise"]) writeFileSync(join(temp, name),
    `#!/bin/sh\necho "${name} $*" >> "${log}"\n[ "${name}" = npm ] || { echo shown; exit "$RESULT"; }\n`, { mode: 0o755 });
  for (const result of [1, 0]) {
    writeFileSync(log, "");
    writeFileSync(summary, "");
    let status: number | null = 0;
    for (const { run } of steps) {
      if (run === undefined || status !== 0) continue;
      status = spawnSync("bash", ["-e", "-c", run], {
        cwd: dir, timeout: 60_000,
        env: { ...process.env, PATH: temp + delimiter + process.env.PATH, RESULT: String(result), GITHUB_STEP_SUMMARY: summary },
      }).status;
    }
    assert.equal(status, result);
    assert.equal(readFileSync(log, "utf8"), "npm ci\nmise run ci\n");
    assert.equal(readFileSync(summary, "utf8"), "shown\n");
  }
});
