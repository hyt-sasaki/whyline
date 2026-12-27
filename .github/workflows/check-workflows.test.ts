import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { array, readYaml, record } from "./required-checks.ts";

const registry = readFileSync(join(import.meta.dirname, "../required-checks.yml"), "utf8");
const before = ["check", "cross-review"];

function checkWorkflows(t: TestContext, files: Record<string, string>, contexts = [...before, "review-route"], checks = registry) {
  const root = mkdtempSync(join(tmpdir(), "whyline-workflows-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "workflows");
  cpSync(import.meta.dirname, dir, { recursive: true });
  writeFileSync(join(root, "required-checks.yml"), checks);
  const rules = join(root, "rules.json");
  writeFileSync(rules, JSON.stringify([{ type: "required_status_checks", parameters: {
    required_status_checks: contexts.map(context => ({ context })),
  } }]));
  for (const [file, yaml] of Object.entries(files)) writeFileSync(join(dir, file), yaml);
  const result = spawnSync(process.execPath, [join(dir, "check-workflows.ts"), "--rules", rules], { encoding: "utf8" });
  assert.ifError(result.error);
  return result;
}

test("the check job runs setup and check:ci once, in order", () => {
  const workflow = readYaml(join(import.meta.dirname, "check.yml"), "check.yml");
  const check = record(record(workflow.jobs, "jobs").check, "check");
  const steps = array(check.steps, "steps").map((step) => record(step, "step"));
  assert.deepEqual(steps.filter((step) => Object.hasOwn(step, "run")).map((step) => step.run),
    ["mise run setup", "mise run check:ci"]);
});

test("the check job and both status publishers pass alongside dashboard and a push-only workflow", (t) => {
  // 実際の workflow 一式をコピーした上で、テスト用に push.yaml を 1 件足す。
  const count = readdirSync(import.meta.dirname).filter(name => name.endsWith(".yml") || name.endsWith(".yaml")).length;
  const result = checkWorkflows(t, {
    "push.yaml": "on: push\njobs:\n  audit:\n    steps:\n      - run: mise run audit:weekly\n",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), `workflow の照合: ${count + 1} 件、違反 0 件`);
});

test("removing review-route from both the registry and the rules still reports its publisher", (t) => {
  const result = checkWorkflows(t, {}, before, registry.replace(/^review-route:.*$/m, ""));
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim(), "review-route.yml/publish-status: .github/required-checks.yml に出どころとして載せるか、" +
    "PR の CI に置かないでください（.github/workflows/AGENTS.md）。");
});

test("before the ruleset update only the missing review-route requirement fails", (t) => {
  const result = checkWorkflows(t, {}, before);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim(), "review-route: .github/required-checks.yml にありますが main の ruleset で必須ではありません。");
});

test("a direct check after check:ci reports the step and where to add the dependency", (t) => {
  const result = checkWorkflows(t, {
    "check.yml": `on: pull_request
jobs:
  check:
    steps:
      - run: mise run setup
      - run: mise run check:ci
      - run: mise run check:types
`,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /check\.yml: job `check` の step 3 .*検査を足すときは mise\.toml の check:ci の depends に足してください/);
});

test("each PR run must be a single allowed command, even in the status publisher", (t) => {
  const result = checkWorkflows(t, {
    "check.yml": `on: [push, pull_request_target]
jobs:
  check:
    steps:
      - run: |
          mise run setup
      - run: mise run check:ci && mise run check:skills
      - run: |
          mise run check:ci
          mise run check:dev-tools
      - run: node dev/check-instructions.ts
      - run: false
`,
    "cross-review.yml": `on:
  pull_request_review:
jobs:
  publish-status:
    steps:
      - uses: actions/github-script@v8
        with:
          script: console.log('publish')
      - run: mise run check
`,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.stderr.trim().split("\n").map((line) => line.split(" の run")[0]), [
    "check.yml: job `check` の step 2",
    "check.yml: job `check` の step 3",
    "check.yml: job `check` の step 4",
    "check.yml: job `check` の step 5",
    "cross-review.yml: job `publish-status` の step 2",
  ]);
});
