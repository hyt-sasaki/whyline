import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readYaml } from "../../.github/workflows/required-checks.ts";
import { repo } from "../github/api.ts";
import { checkDashboardSource, checkRoadmapSource } from "../github/ci.ts";

type Step = { id?: string; uses?: string; with?: Record<string, unknown>; run?: string; env?: object };
type Job = { permissions: object; steps: Step[]; needs?: string; outputs?: object; concurrency?: object };

test("check と相互レビューの完了だけを受け、main で動く 2 つの job のうちマージ側だけが書き込む", () => {
  const dir = join(import.meta.dirname, "../../.github/workflows");
  const workflow = (file: string) => readYaml(join(dir, file), file);
  const file = "auto-merge.yml";
  const config = workflow(file);
  assert.deepEqual(config.on, { workflow_run: {
    workflows: [workflow("check.yml").name, workflow("cross-review.yml").name], types: ["completed"],
  } });
  assert.deepEqual(config.permissions, {});
  const jobs = config.jobs as Record<string, Job>;
  assert.deepEqual(Object.keys(jobs).sort(), ["merge", "route"]);
  const { route, merge } = jobs;
  assert.deepEqual(route.permissions, { contents: "read", "pull-requests": "read", statuses: "read" });
  assert.deepEqual(merge.permissions, {
    contents: "write", actions: "write", issues: "write", "pull-requests": "read", statuses: "read", checks: "read",
  });
  assert.equal(merge.needs, "route");
  assert.deepEqual(merge.concurrency, { group: "auto-merge-main", queue: "max" });
  for (const job of [route, merge]) {
    const actions = job.steps.filter(step => step.uses);
    assert.equal(actions.length, job === route ? 3 : 2);
    assert.match(actions[0].uses!, /^actions\/checkout@[a-f0-9]{40}$/);
    assert.deepEqual(actions[0].with, {
      ref: job === route ? "${{ github.sha }}" : "refs/heads/main", "persist-credentials": false,
    });
    assert.match(actions[1].uses!, /^jdx\/mise-action@[a-f0-9]{40}$/);
    assert.equal(actions[1].with?.cache, false);
    if (job === merge) assert.equal(actions[1].with?.github_token, "");
  }
  const target = route.steps.findIndex(step => step.id === "target");
  const refresh = route.steps[target + 1];
  assert.equal(refresh.uses, route.steps[0].uses);
  assert.deepEqual(refresh.with, { ref: "refs/heads/main", "fetch-depth": 0, "persist-credentials": false });
  assert.deepEqual(route.steps.filter(step => step.run).map(step => step.run), [
    "node dev/merge/auto-merge.ts select", "npm ci --omit=dev --ignore-scripts --no-audit --no-fund",
    "node dev/merge/merge-route.ts",
  ]);
  assert.deepEqual(route.steps.find(step => step.id === "route")?.env, { TARGET: "${{ steps.target.outputs.target }}" });
  assert.deepEqual(route.outputs, { candidate: "${{ steps.route.outputs.candidate }}" });
  assert.deepEqual(merge.steps.filter(step => step.run), [{
    run: "node dev/merge/auto-merge.ts merge",
    env: { GH_TOKEN: "${{ github.token }}", CANDIDATE: "${{ needs.route.outputs.candidate }}" },
  }]);
  assert.doesNotMatch(readFileSync(join(dir, file), "utf8"), /secrets\.|download-artifact|head_sha|head_ref|working-directory|continue-on-error/);
});

test("workflow_dispatch でページと固定 Issue を更新できるのは同じリポジトリの main だけ", () => {
  const env = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: repo,
    GITHUB_REF: "refs/heads/main", GH_TOKEN: "fixture" };
  for (const check of [checkDashboardSource, checkRoadmapSource]) {
    assert.doesNotThrow(() => check(env));
    for (const change of [{ GITHUB_ACTIONS: "false" }, { GITHUB_REPOSITORY: "other/fork" }, { GITHUB_REF: "refs/heads/topic" },
      { GITHUB_REF: "refs/tags/main" }, { GITHUB_EVENT_NAME: "pull_request" }, { GITHUB_EVENT_NAME: "pull_request_target" }]) {
      assert.throws(() => check({ ...env, ...change }));
    }
  }
});
