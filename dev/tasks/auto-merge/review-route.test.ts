import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { array, readYaml, record } from "../../../.github/workflows/required-checks.ts";
import { repo as fullName } from "../../modules/github/api.ts";
import { fakeGitHub } from "../../modules/github/fake-github.ts";
import { publish } from "./review-route.ts";
import { reviewTarget } from "./review-target.ts";

const sha = "a".repeat(40);
const base = "b".repeat(40);
const repo = { id: 1 };
const pull = { number: 7, head: { ref: "topic", sha, repo }, base: { ref: "main", sha: base, repo } };
const run = { head_sha: sha, head_branch: pull.head.ref, head_repository: pull.head.repo, pull_requests: [pull] };

test("check の完了後、PR を読む job は書き込み権限も checkout の認証情報も持たない", () => {
  const file = join(import.meta.dirname, "../../../.github/workflows/review-route.yml");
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
  const initial = ["bug", "review:manual", "review:diff", "review:summary", "review:drift", "手動マージ"];
  const gh = fakeGitHub(t, { number: 7, head: sha, labels: initial, statuses: [] });
  const file = join(gh.bin, "route.json");
  if (output !== undefined) writeFileSync(file, output);
  execFileSync(process.execPath, [join(import.meta.dirname, "review-route.ts"), "7", sha, file], {
    env: { PATH: [gh.bin, process.env.PATH].join(delimiter) }, timeout: 30_000,
  });
  return gh.read();
}

test("最初の理由だけを 1 行にし、補助文字を途中で切らずに 140 文字に収める", (t) => {
  const result = send(t, JSON.stringify({ route: "diff", reasons: ["a\nb", "二番目"] }));
  assert.equal(result.statuses[0].description, "差分を読む：a b");
  assert.deepEqual(result.labels, ["bug", "review:manual", "review:diff", "手動マージ"]);
  const drift = send(t, JSON.stringify({ route: "drift", reasons: ["docs/"] }));
  assert.equal(drift.statuses[0].description, "ずれだけ見る：docs/");
  assert.deepEqual(drift.labels, ["bug", "review:manual", "review:drift"]);
  const long = send(t, JSON.stringify({ route: "diff", reasons: ["𠮷".repeat(150)] }));
  assert.equal(long.statuses[0].description, "差分を読む：" + "𠮷".repeat(134));
});

test("出力がないか区分や理由が不正なら error にして、区分のラベルをすべて外す", (t) => {
  for (const output of [undefined, "{", "null", '{"route":"constructor","reasons":["x"]}',
    ...[[], [null], [" "], "x"].map((reasons) => JSON.stringify({ route: "drift", reasons }))]) {
    const result = send(t, output);
    assert.equal(result.statuses[0].state, "error", output);
    assert.deepEqual(result.labels, ["bug", "review:manual", "手動マージ"], output);
  }
});

test("「ずれだけ見る」の PR でも、自動ではマージしない PR なら「手動マージ」を付け、当てはまらなくなったら外す", (t) => {
  const { bin } = fakeGitHub(t, { number: 7, head: sha, labels: [], statuses: [] });
  const file = join(bin, "route.json");
  writeFileSync(file, JSON.stringify({ route: "drift", reasons: ["docs/a.md"] }));
  const own = { id: 1, full_name: fullName };
  const open = { state: "open", head: { sha, repo: own }, base: { ref: "main", repo: own } };
  function left(changes: object, before: string[]) {
    let names = before;
    publish((method, path, input) => {
      if (method === "GET") return { ...open, labels: names.map(name => ({ name })), ...changes };
      if (method === "DELETE") names = names.filter(name => !path.endsWith(`/${encodeURIComponent(name)}`));
      else if (path.endsWith("/labels")) names = [...names, ...(input as { labels: string[] }).labels];
      return names.map(name => ({ name }));
    }, "7", sha, file);
    return names;
  }
  const fork = { id: 2, full_name: "someone/whyline" };
  for (const [name, changes] of Object.entries({
    "Stacked PR": { stack: { number: 3 } },
    "行き先が main でない": { base: { ref: "topic", repo: own } },
    "フォーク": { head: { sha, repo: fork } },
    "消えたフォーク": { head: { sha, repo: null } },
  })) assert.deepEqual(left(changes, ["bug"]), ["bug", "review:drift", "手動マージ"], name);
  assert.deepEqual(left({}, ["gate-override"]), ["gate-override", "review:drift", "手動マージ"]);
  assert.deepEqual(left({}, ["bug", "review:drift", "手動マージ"]), ["bug", "review:drift"]);
});

test("一つ目のラベルを外した直後に push されたら、新しい区分を書き込まない", (t) => {
  const { bin } = fakeGitHub(t, { number: 7, head: sha, labels: [], statuses: [] });
  const file = join(bin, "route.json");
  writeFileSync(file, JSON.stringify({ route: "diff", reasons: ["rules/x.rq"] }));
  let head = sha;
  publish((method, path) => {
    if (path === `statuses/${sha}`) return;
    if (method === "GET") return { state: "open", head: { sha: head }, labels: [{ name: "review:drift" }] };
    assert.equal(head, sha);
    assert.equal(method, "DELETE");
    head = "c".repeat(40);
  }, "7", sha, file);
  assert.notEqual(head, sha);
});
