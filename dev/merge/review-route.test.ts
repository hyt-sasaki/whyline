import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { array, readYaml, record } from "../../.github/workflows/required-checks.ts";
import { fakeGitHub } from "../github/fake-github.ts";
import { publish } from "./review-route.ts";
import { reviewTarget } from "./review-target.ts";

const sha = "a".repeat(40);
const base = "b".repeat(40);
const repo = { id: 1 };
const pull = { number: 7, head: { ref: "topic", sha, repo }, base: { ref: "main", sha: base, repo } };
const run = { head_sha: sha, head_branch: pull.head.ref, head_repository: pull.head.repo, pull_requests: [pull] };

test("check の完了後、PR を読む job は書き込み権限も checkout の認証情報も持たない", () => {
  const file = join(import.meta.dirname, "../../.github/workflows/review-route.yml");
  const workflow = readYaml(file, "review-route");
  assert.deepEqual(workflow.on, { workflow_run: { workflows: ["check"], types: ["completed"] } });
  const jobs = record(workflow.jobs, "jobs");
  const route = record(jobs.route, "route");
  assert.deepEqual(route.permissions, { contents: "read", "pull-requests": "read" });
  const steps = array(route.steps, "steps").map((step) => record(step, "step"));
  const checkouts = steps.filter(({ uses }) => String(uses).startsWith("actions/checkout@"))
    .map((step) => record(step.with, "checkout"));
  assert.deepEqual(checkouts.map((step) => step["persist-credentials"]), [false, false]);
  assert.deepEqual(checkouts.map((step) => step.ref), ["${{ github.sha }}", "${{ github.event.workflow_run.head_sha }}"]);
  assert.notEqual(checkouts[0].path, checkouts[1].path);
  const judge = steps.find(({ id }) => id === "route");
  assert.deepEqual(judge?.env, { CHECK_BASE: "${{ steps.target.outputs.base }}" });
  assert.equal(judge?.["working-directory"], checkouts[1].path);
  assert.match(String(judge?.run), /env -i .*\n\s*node "\$GITHUB_WORKSPACE\/main\/src\/main.ts" route --base "\$CHECK_BASE"/);
  const writer = record(jobs["publish-status"], "publish-status");
  assert.deepEqual(writer.permissions, {
    contents: "read", "pull-requests": "write", statuses: "write",
  });
  const writeSteps = array(writer.steps, "steps").map((step) => record(step, "step"));
  assert.deepEqual(writeSteps.filter(({ uses }) => String(uses).startsWith("actions/checkout@")).map((step) => step.with),
    [{ ref: checkouts[0].ref, "persist-credentials": false }]);
  assert.equal(writeSteps.filter((step) => step.run).length, 1);
  assert.equal(record(writeSteps.at(-1)?.env, "env").COMMIT, checkouts[1].ref);
});

test("check が記録した PR の base を使い、fork の同名ブランチを取り違えない", () => {
  const target = { number: 7, base };
  assert.deepEqual(reviewTarget(() => assert.fail(), run), target);
  const fork = { ...run, pull_requests: [] };
  assert.deepEqual(reviewTarget((method, path) => {
    assert.equal(method, "GET");
    assert.equal(path.split("?")[0], `commits/${sha}/pulls`);
    return [{ ...pull, number: 8, head: { ...pull.head, repo: { id: 2 } } }, pull];
  }, fork), target);
  assert.throws(() => reviewTarget(() => [pull, { ...pull, number: 9 }], fork), /絞れません/);
  assert.throws(() => reviewTarget(() => [], fork), /絞れません/);
});

function send(t: TestContext, output?: string) {
  const initial = ["bug", "review:manual", "review:auto-merge", "review:read-all", "review:read-contract",
    "review:diff", "review:summary"];
  const gh = fakeGitHub(t, { number: 7, head: sha, labels: initial, statuses: [] });
  const file = join(gh.bin, "route.json");
  if (output !== undefined) writeFileSync(file, output);
  execFileSync(process.execPath, [join(import.meta.dirname, "review-route.ts"), "7", sha, file], {
    env: { PATH: [gh.bin, process.env.PATH].join(delimiter) }, timeout: 30_000,
  });
  return gh.read();
}

test("最初の理由だけを 1 行にし、補助文字を途中で切らずに 140 文字に収める", (t) => {
  const result = send(t, JSON.stringify({ route: "read-all", reasons: ["a\nb", "二番目"] }));
  assert.equal(result.statuses[0].description, "全部読む：a b");
  assert.deepEqual(result.labels, ["bug", "review:manual", "review:read-all"]);
  const renamed = send(t, JSON.stringify({ route: "drift", reasons: ["docs/"] }));
  assert.equal(renamed.statuses[0].description, "ずれだけ見る：docs/");
  assert.deepEqual(renamed.labels, ["bug", "review:manual", "review:drift"]);
  const long = send(t, JSON.stringify({ route: "read-all", reasons: ["𠮷".repeat(150)] }));
  assert.equal(long.statuses[0].description, "全部読む：" + "𠮷".repeat(135));
});

test("出力がないか区分や理由が不正なら error にして、区分のラベルをすべて外す", (t) => {
  for (const output of [undefined, "{", "null", '{"route":"constructor","reasons":["x"]}',
    ...[[], [null], [" "], "x"].map((reasons) => JSON.stringify({ route: "auto-merge", reasons }))]) {
    const result = send(t, output);
    assert.equal(result.statuses[0].state, "error", output);
    assert.deepEqual(result.labels, ["bug", "review:manual"], output);
  }
});

test("一つ目のラベルを外した直後に push されたら、新しい区分を書き込まない", (t) => {
  const { bin } = fakeGitHub(t, { number: 7, head: sha, labels: [], statuses: [] });
  const file = join(bin, "route.json");
  writeFileSync(file, JSON.stringify({ route: "read-all", reasons: ["rules/x.rq"] }));
  let head = sha;
  publish((method, path) => {
    if (path === `statuses/${sha}`) return;
    if (method === "GET") return { state: "open", head: { sha: head }, labels: [{ name: "review:auto-merge" }] };
    assert.equal(head, sha);
    assert.equal(method, "DELETE");
    head = "c".repeat(40);
  }, "7", sha, file);
  assert.notEqual(head, sha);
});
