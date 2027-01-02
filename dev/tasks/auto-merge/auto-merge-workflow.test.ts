import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readYaml } from "../../../.github/workflows/required-checks.ts";
import { sha } from "../../modules/github/responses.ts";
import { repo } from "../../modules/github/api.ts";
import { checkDashboardSource, checkMergeSource, checkRoadmapSource } from "../../modules/github/ci.ts";

type Step = { id?: string; uses?: string; with?: Record<string, unknown>; run?: string; env?: object };
type Job = { permissions: object; steps: Step[]; needs?: string; outputs?: object; concurrency?: object };

const root = join(import.meta.dirname, "../../..");
const dir = join(root, ".github/workflows");
const workflow = (file: string) => readYaml(join(dir, file), file);

test("check と相互レビューの完了だけを受け、main で動く 2 つの job のうちマージ側だけが書き込む", () => {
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
    "node dev/tasks/auto-merge/auto-merge.ts select", "npm ci --omit=dev --ignore-scripts --no-audit --no-fund",
    "node dev/tasks/auto-merge/merge-route.ts",
  ]);
  assert.deepEqual(route.steps.find(step => step.id === "route")?.env, { TARGET: "${{ steps.target.outputs.target }}" });
  assert.deepEqual(route.outputs, { candidate: "${{ steps.route.outputs.candidate }}" });
  assert.deepEqual(merge.steps.filter(step => step.run), [{
    run: "node dev/tasks/auto-merge/auto-merge.ts merge",
    env: { GH_TOKEN: "${{ github.token }}", CANDIDATE: "${{ needs.route.outputs.candidate }}" },
  }]);
  assert.doesNotMatch(readFileSync(join(dir, file), "utf8"), /secrets\.|download-artifact|head_sha|head_ref|working-directory|continue-on-error/);
});

test("各 workflow の run で node が起動するファイルがある", () => {
  const nodeFile = /(?:^|[\s;&|])node[ \t]+(?:"([^"]+)"|'([^']+)'|([^\s;&|<>]+))/g;
  let commands = 0;
  for (const file of readdirSync(dir).filter(name => name.endsWith(".yml"))) {
    const jobs = workflow(file).jobs as Record<string, Job>;
    for (const step of Object.values(jobs).flatMap(job => job.steps ?? [])) {
      for (const [, double, single, plain] of (step.run ?? "").matchAll(nodeFile)) {
        const path = (double ?? single ?? plain).replace(/^\$GITHUB_WORKSPACE\/main\//, "");
        assert.ok(statSync(join(root, path), { throwIfNoEntry: false })?.isFile(), `${file}: node ${path}`);
        commands++;
      }
    }
  }
  assert.ok(commands > 0);
});

test("ページと固定 Issue の更新、自動マージは同じリポジトリの main で許可したイベントだけを受け付ける", () => {
  const env = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: repo,
    GITHUB_REF: "refs/heads/main", GH_TOKEN: "fixture" };
  const merge = { ...env, GITHUB_EVENT_NAME: "workflow_run", GITHUB_SHA: "a".repeat(40) };
  const checkMerge = (source: NodeJS.ProcessEnv) => checkMergeSource(source, sha);
  for (const [check, source] of [[checkDashboardSource, env], [checkRoadmapSource, env], [checkMerge, merge]] as const) {
    assert.doesNotThrow(() => check(source));
    for (const change of [{ GITHUB_ACTIONS: "false" }, { GITHUB_REPOSITORY: "other/fork" }, { GITHUB_REF: "refs/heads/topic" },
      { GITHUB_REF: "refs/tags/main" }, { GITHUB_EVENT_NAME: "pull_request" }, { GITHUB_EVENT_NAME: "pull_request_target" }]) {
      assert.throws(() => check({ ...source, ...change }), JSON.stringify(change));
    }
  }
  for (const change of [{ GITHUB_EVENT_NAME: "workflow_dispatch" }, { GITHUB_EVENT_NAME: "push" }, { GH_TOKEN: "" }, { GH_TOKEN: " " },
    { GITHUB_SHA: "" }, { GITHUB_SHA: "g".repeat(40) }, { GITHUB_SHA: "a".repeat(39) }]) {
    assert.throws(() => checkMerge({ ...merge, ...change }), JSON.stringify(change));
  }
});
