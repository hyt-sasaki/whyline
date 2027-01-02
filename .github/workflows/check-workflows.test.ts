import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { array, githubActionsId, readYaml, record } from "./required-checks.ts";

const registry = readFileSync(join(import.meta.dirname, "../required-checks.yml"), "utf8");
const beforeReviewRoute = ["check", "cross-review"].map(context => ({ context, integration_id: githubActionsId }));
const reviewRoute = { context: "review-route", integration_id: githubActionsId };
const unlisted = ".github/required-checks.yml に出どころとして載せるか、PR の CI に置かないでください（.github/workflows/AGENTS.md）。";

type Options = { contexts?: { context: string; integration_id?: unknown }[]; checks?: string };
function checkWorkflows(t: TestContext, files: Record<string, string>,
    { contexts = [...beforeReviewRoute, reviewRoute], checks = registry }: Options = {}) {
  const root = mkdtempSync(join(tmpdir(), "whyline-workflows-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "workflows");
  cpSync(import.meta.dirname, dir, { recursive: true });
  writeFileSync(join(root, "required-checks.yml"), checks);
  const rules = join(root, "rules.json");
  writeFileSync(rules, JSON.stringify([{ type: "required_status_checks", parameters: {
    required_status_checks: contexts,
  } }]));
  for (const [file, yaml] of Object.entries(files)) writeFileSync(join(dir, file), yaml);
  const result = spawnSync(process.execPath, [join(dir, "check-workflows.ts"), "--rules", rules], { encoding: "utf8" });
  assert.ifError(result.error);
  return result;
}

test("PR の検査は、setup のあとに check:ci と check:dev-tools を別々のジョブで動かし、check は両方の結果を待つ", () => {
  const jobs = record(readYaml(join(import.meta.dirname, "check.yml"), "check.yml").jobs, "jobs");
  const checks = record(jobs.checks, "checks");
  const steps = array(checks.steps, "steps").map((step) => record(step, "step"));
  assert.deepEqual(steps.filter((step) => Object.hasOwn(step, "run")).map((step) => step.run),
    ["mise run setup", "mise run ${{ matrix.task }}"]);
  assert.deepEqual(record(checks.strategy, "strategy").matrix, { task: ["check:ci", "check:dev-tools"] });
  // Stack の上の PR では github.base_ref が main になり、下の PR の変更まで数えて落ちる（#621）。
  assert.equal(record(steps.at(-1)?.env, "env").CHECK_BASE, "${{ github.event_name == 'pull_request' && 'HEAD^1' || '' }}");
  assert.deepEqual(record(jobs.check, "check").needs, ["checks"]);
});

test("check ジョブ、commit status を書く 2 つの workflow、dashboard、push だけで動く workflow がそろっていると、照合に通る", (t) => {
  // 実際の workflow 一式をコピーした上で、テスト用に push.yaml を 1 件足す。
  const count = readdirSync(import.meta.dirname).filter(name => name.endsWith(".yml") || name.endsWith(".yaml")).length;
  const result = checkWorkflows(t, {
    "push.yaml": "on: push\njobs:\n  audit:\n    steps:\n      - run: mise run audit:weekly\n",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), `workflow の照合: ${count + 1} 件、違反 0 件`);
});

test("review-route を登録簿と main の ruleset の両方から消しても、commit status を書くジョブが残っていれば、未登録と報告する", (t) => {
  const result = checkWorkflows(t, {}, { contexts: beforeReviewRoute, checks: registry.replace(/^review-route:.*$/m, "") });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim(), `review-route.yml/publish-status: ${unlisted}`);
});

test("ruleset を更新する前は、review-route が必須でないことだけを報告する", (t) => {
  const result = checkWorkflows(t, {}, { contexts: beforeReviewRoute });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim(), "review-route: .github/required-checks.yml にありますが main の ruleset で必須ではありません。");
});

for (const [label, fields] of [["未指定", {}], ["42", { integration_id: 42 }]] as const) {
  test(`review-route の integration_id が ${label} なら落ち、直し方を示す`, (t) => {
    const result = checkWorkflows(t, {}, { contexts: [...beforeReviewRoute, { context: "review-route", ...fields }] });
    assert.equal(result.status, 1, result.stderr);
    const message = result.stderr.trim();
    assert.match(message, /^review-route: .*main の ruleset.*GitHub Actions/);
    assert.ok(message.includes(`integration_id: ${label} → ${githubActionsId}`));
    assert.match(message, /管理者.*mise run ruleset:apply -- --pr <番号>.*差分.*--yes/);
    assert.equal(message.split("\n").length, 1);
  });
}

test("同じ名前の必須チェックが 2 件あれば、片方の発行元が正しくても、違うほうを報告する", (t) => {
  const result = checkWorkflows(t, {}, { contexts: [
    { context: "check", integration_id: null }, ...beforeReviewRoute,
    { context: "cross-review", integration_id: String(githubActionsId) }, reviewRoute,
  ] });
  assert.equal(result.status, 1, result.stderr);
  const messages = result.stderr.trim().split("\n");
  assert.equal(messages.length, 2);
  assert.match(messages[0], /^check: .*integration_id: 未指定/);
  assert.ok(messages[1].startsWith("cross-review: ") && messages[1].includes(`integration_id: "${githubActionsId}"`));
});

test("workflow_run のジョブに permissions がなければ workflow 全体の権限で判定し、commit status を書けるのに未登録なら、PR のジョブと同じ文で報告する", (t) => {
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

test("commit status を読むだけの workflow と、push だけで書く workflow は、登録がなくても通る", (t) => {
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

test("登録した workflow_run のジョブに書き込みの権限がないか、commit status として登録していないと落ちる", (t) => {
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

test("workflow_run の workflow に continue-on-error があるか、PR でも動く workflow の run に許していないコマンドがあると落ちる", (t) => {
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

test("PR のジョブの表示名が登録と違えば落ちる", (t) => {
  const result = checkWorkflows(t, {
    "check.yml": "on: pull_request\njobs:\n  check: { name: renamed }\n",
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /check: check\.yml\/check の表示名は renamed です/);
});

test("結果をまとめるジョブが前の失敗で飛ばされるか失敗を見ない、分けて動かすタスクに許していないものがある、待つ一覧にないジョブがあるときは、どれも落ちる", (t) => {
  const real = readFileSync(join(import.meta.dirname, "check.yml"), "utf8");
  const gate = "if: always()\n    needs: [checks]";
  const step = "=~ ^(success)+$ ]]";
  const tasks = 'task: ["check:ci", "check:dev-tools"]';
  assert.ok(real.includes(gate) && real.includes(step) && real.includes(tasks));
  const ignoresFailure = [
    real.replace(gate, "needs: [checks]"),
    real.replace(gate, "if: success()\n    needs: [checks]"),
    real.replace(gate, "if: '!cancelled()'\n    needs: [checks]"),
    real.replace(step, step + " || true"),
    real.replace(step, "=~ success ]]"),
    real + "        if: failure()\n",
    real + "      - run: mise run setup\n",
  ];
  const otherTasks = [
    real.replace(tasks, 'task: ["check:ci", "check:lint"]'),
    real.replace(tasks, "task: []"),
    real.replace(tasks, tasks + '\n        exclude: [{ task: "check:dev-tools" }]'),
  ];
  // 起動を 1 回で済ませるため、書き方ごとに別の workflow として一度に調べる。元の check.yml にはジョブを 1 つ足す。
  const result = checkWorkflows(t, {
    "check.yml": real + "  extra:\n    steps:\n      - run: mise run check:ci\n",
    ...Object.fromEntries(ignoresFailure.map((yaml, i) => [`gate-${i}.yml`, yaml])),
    ...Object.fromEntries(otherTasks.map((yaml, i) => [`tasks-${i}.yml`, yaml])),
  });
  assert.equal(result.status, 1, result.stderr);
  const messages = result.stderr.trim().split("\n");
  for (const i of ignoresFailure.keys()) {
    const found = messages.filter((line) => line.startsWith(`gate-${i}.yml: `));
    assert.equal(found.length, 1, ignoresFailure[i]);
    assert.match(found[0], /job `check` .*スキップを合格と扱います.*if: always\(\).*join\(needs\.\*\.result/);
  }
  for (const i of otherTasks.keys()) {
    const found = messages.filter((line) => line.startsWith(`tasks-${i}.yml: `));
    assert.equal(found.length, 1, otherTasks[i]);
    assert.match(found[0], /job `checks` の step 4 の run は /);
  }
  assert.deepEqual(messages.filter((line) => line.startsWith("check.yml")), [`check.yml/extra: ${unlisted}`]);
});

test("check:ci のあとで検査を直接動かすと、その step と、検査を足す場所を示す", (t) => {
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

test("PR で動く run に、許したコマンド 1 つのほかを書くと、commit status を書くジョブでも落ちる", (t) => {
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
      - run: node dev/tasks/agents/check-instructions.ts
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
