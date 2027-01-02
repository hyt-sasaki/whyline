// SPEC-ppab: in a repository set up by `whyline init`, a stacked PR is checked against what it merges into, not against main.
// The lower PR changes the check side and the upper one the implementation, so counting both is a SPEC-2cmn violation.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { commit, git } from "../test-support/commit.ts";
import { whyline } from "./route.ts";
import { GOAL, GROUP, KIT, REQ, ledger, makeRepo, mise, miseEnv, tempDir } from "../test-support/run.ts";
import { checkWorkflow } from "./workflow.ts";

const LOWER_PR = { "acceptance/lower.ts": "export {};\n" };
const UPPER_PR = { "src/upper.ts": "export {};\n" };
// GitHub checks out a merge commit, and its first parent is what the PR merges into: here, the lower PR.
const MERGED_INTO = "HEAD^1";

const variables = (place: object) => (place as { env?: NodeJS.ProcessEnv }).env;

test("PR を積んだとき、置かれた GitHub の設定は、下の PR の変更を検査にも区分にも数えない", async () => {
  // GIVEN: whyline init を済ませた main に、検査側だけを変える下の PR と、実装だけを変える上の PR を積み、GitHub と同じマージのコミットを取り出した
  const dir = makeRepo({ ".gitignore": "node_modules/\n" });
  assert.equal((await whyline(dir, "init")).status, 0);
  mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(dir, "node_modules/.bin/whyline"), `#!/bin/sh\nexec "${process.execPath}" "${join(KIT, "src/main.ts")}" "$@"\n`, { mode: 0o755 });
  commit(dir, { "ledger/first.cue": ledger(GOAL, GROUP, REQ) });
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(dir, "switch", "-q", "-c", "lower");
  commit(dir, LOWER_PR);
  git(dir, "switch", "-q", "-c", "upper");
  commit(dir, UPPER_PR);
  git(dir, "switch", "-q", "--detach", "lower");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "merge", "-q", "--no-ff", "-m", "merge", "upper");

  // WHEN: 置かれた設定のとおりに、上の PR の mise run ci（中で mise run check を呼ぶ）を動かす
  const { workflow, job, steps } = checkWorkflow(dir);
  const step = steps.find(({ run }) => run?.includes("mise run ci"));
  assert.ok(step?.run);
  const summary = join(tempDir("summary"), "summary.md");
  const ci = spawnSync("bash", ["-e", "-c", step.run], {
    cwd: dir, encoding: "utf8", timeout: 120_000,
    env: { ...miseEnv(dir), ...variables(workflow), ...variables(job), ...variables(step), GITHUB_STEP_SUMMARY: summary },
  });

  // THEN: 検査が通り、区分は上の PR だけを見たものになる
  assert.equal(ci.status, 0, ci.stdout + ci.stderr);
  const upperOnly = await whyline(dir, "route", "--text", "--base", MERGED_INTO);
  assert.deepEqual(readFileSync(summary, "utf8").split("\n").filter((line) => line.trim() !== ""), upperOnly.lines);

  // THEN: CHECK_BASE がなければ main と比べるので、2 つの PR を合わせて数える
  const onMain = mise(dir, "run", "check");
  assert.notEqual(onMain.status, 0);
  assert.match(onMain.stdout, /SPEC-2cmn/);
});
