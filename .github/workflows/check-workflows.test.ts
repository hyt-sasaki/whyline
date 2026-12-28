import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { array, readYaml, record } from "./required-checks.ts";

const registry = readFileSync(join(import.meta.dirname, "../required-checks.yml"), "utf8");
const beforeReviewRoute = ["check", "cross-review"];
const unlisted = ".github/required-checks.yml に出どころとして載せるか、PR の CI に置かないでください（.github/workflows/AGENTS.md）。";

function checkWorkflows(t: TestContext, files: Record<string, string>,
    { contexts = [...beforeReviewRoute, "review-route"], checks = registry } = {}) {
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
  const result = checkWorkflows(t, {}, { contexts: beforeReviewRoute, checks: registry.replace(/^review-route:.*$/m, "") });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim(), `review-route.yml/publish-status: ${unlisted}`);
});

test("before the ruleset update only the missing review-route requirement fails", (t) => {
  const result = checkWorkflows(t, {}, { contexts: beforeReviewRoute });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim(), "review-route: .github/required-checks.yml にありますが main の ruleset で必須ではありません。");
});

test("workflow_run inherits permissions only if the job omits them and uses the same diagnostic as a PR job", (t) => {
  const result = checkWorkflows(t, {
    "extra.yml": `on: [push, workflow_run]
permissions: { statuses: write }
jobs:
  inherited:
    steps:
      - run: node publish.ts
  disabled: { permissions: {} }
  unrelated: { permissions: { contents: write } }
  reader: { permissions: { statuses: read } }
  limited: { permissions: read-all }
  writer: { permissions: write-all }
`,
    "pr.yml": "on: pull_request\njobs:\n  extra: {}\n",
  });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.stderr.trim().split("\n"), [
    `extra.yml/inherited: ${unlisted}`, `extra.yml/writer: ${unlisted}`, `pr.yml/extra: ${unlisted}`,
  ]);
});

test("a merge workflow reading statuses and a push-only writer need no registry entries", (t) => {
  const result = checkWorkflows(t, {
    "merge.yml": `on: workflow_run
jobs:
  merge:
    permissions: { statuses: read, contents: write, actions: write }
    steps:
      - run: node merge.ts
`,
    "other.yml": "on: push\npermissions: { statuses: write }\njobs:\n  publish: {}\n",
  });
  assert.equal(result.status, 0, result.stderr);
});

test("a listed workflow_run publisher needs status write access and must be listed as a commit status", (t) => {
  const reader = checkWorkflows(t, {
    "review-route.yml": `on: workflow_run
permissions: { statuses: write }
jobs:
  publish-status:
    permissions: { statuses: read }
`,
  });
  assert.equal(reader.status, 1, reader.stderr);
  assert.match(reader.stderr, /review-route: review-route\.yml\/publish-status .*statuses: write/);
  const asJob = checkWorkflows(t, {
    "review-route.yml": "on: workflow_run\npermissions: write-all\njobs:\n  publish-status: { name: review-route }\n",
  }, { checks: registry.replace("commit_status_from: review-route.yml", "job: review-route.yml") });
  assert.equal(asJob.status, 1, asJob.stderr);
  assert.match(asJob.stderr, /review-route: review-route\.yml\/publish-status .*commit_status_from/);
});

test("workflow_run keeps the continue-on-error ban and a PR trigger still restricts run", (t) => {
  const result = checkWorkflows(t, {
    "check.yml": "on: [workflow_run, pull_request]\njobs:\n  check:\n    steps:\n      - run: node check.ts\n",
    "review-route.yml": `on: workflow_run
jobs:
  publish-status:
    permissions: { statuses: write }
    continue-on-error: false
    steps:
      - run: node publish.ts
        continue-on-error: true
`,
  });
  assert.equal(result.status, 1, result.stderr);
  const problems = result.stderr.trim().split("\n");
  assert.equal(problems.length, 3, result.stderr);
  assert.match(problems[0], /check\.yml: .*step 1 の run/);
  assert.match(problems[1], /review-route\.yml: job `publish-status` に continue-on-error/);
  assert.match(problems[2], /review-route\.yml: .*step 1 に continue-on-error/);
});

test("a PR job still needs its display name in the registry", (t) => {
  const result = checkWorkflows(t, {
    "check.yml": "on: pull_request\njobs:\n  check: { name: renamed }\n",
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /check: check\.yml\/check の表示名は renamed です/);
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
