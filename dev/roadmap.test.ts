import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readYaml, requiredSources } from "../.github/workflows/required-checks.ts";
import { repo, type Api } from "./roadmap-github.ts";
import { updateRoadmap } from "./roadmap-issue.ts";

function board() {
  // #8〜#16 の Sub-issues。S2 は a、b、c の 3 件。
  const slices = [[5, 5], [1, 4], [0, 2], [0, 2], [0, 2], [0, 3], [0, 3], [1, 3], [0, 3]];
  const parents = slices.map(([completed, total], i) => ({
    number: 8 + i, state: i ? "open" : "closed", milestone: { number: 1 }, sub_issues_summary: { completed, total },
  }));
  const issues: unknown[] = [...parents, { number: 124, state: "open", milestone: { number: 7 } },
    { ...parents[0], number: 201, pull_request: {} }, { number: 202, pull_request: {}, state: "open", milestone: { number: 7 } },
    { number: 203, title: "ロードマップ", user: { login: "stranger" }, body: "<!-- whyline:roadmap -->" }];
  const writes: string[] = [];
  let pinned = false;
  let body = "";
  const api: Api = (method, path, data) => {
    if (method === "GET") {
      const page = Number(new URLSearchParams(path.split("?")[1]).get("page"));
      if (path.startsWith("issues?")) return issues.slice(100 * (page - 1), 100 * page);
      if (path.startsWith("milestones?")) return Array.from({ length: 7 }, (_, i) => ({ number: i + 1 }));
      assert.fail(`unexpected GET ${path}`);
    }
    if (path === "graphql") {
      const input = data as { query: string; variables: { id: string } };
      assert.equal(input.variables.id, "I_204");
      if (input.query.startsWith("query")) return { data: { node: { isPinned: pinned } } };
      assert.match(input.query, /pinIssue/);
      writes.push("pin");
      pinned = true;
      return { data: { pinIssue: { issue: { isPinned: pinned } } } };
    }
    assert.equal(`${method} ${path}`, method === "POST" ? "POST issues" : "PATCH issues/204");
    assert.deepEqual(Object.keys(data as object).sort(), method === "POST" ? ["body", "title"] : ["body", "state", "title"]);
    writes.push(`${method} ${path}`);
    const item = data as { title: string; body: string };
    assert.equal(item.title, "ロードマップ");
    body = item.body;
    const result = { ...item, user: { login: "github-actions[bot]" }, number: 204, node_id: "I_204" };
    if (method === "POST") issues.push(result);
    return result;
  };
  return { api, issues, writes, body: () => body };
}

test("the roadmap shows only Issue progress for six milestones, all nine slices and development", () => {
  const { api, body, writes } = board();
  updateRoadmap(api);
  const text = body();
  assert.deepEqual(text.match(/^#{2,3} .+$/gm), ["## 本機能", "### M1 のスライス", "## 開発者体験"]);
  assert.doesNotMatch(text, /マージ|\/pull\/|24 時間|14 日間|7 日以上/);
  assert.ok(text.endsWith("<!-- whyline:roadmap -->"));
  const goal = JSON.parse(execFileSync("cue", ["export", "ledger/goals.cue", "-e", 'nodes["GOAL-9bj3"]'], { encoding: "utf8" }));
  assert.ok(text.includes(`GOAL-9bj3） | ${goal.status} | 1 / 9 | ${goal.due ?? "未定"}`));
  assert.equal(text.match(/\[M\d\]/g)?.length, 6);
  assert.doesNotMatch(text, /GOAL-4k7m/);
  assert.match(text, /開いている Issue.*は 1 件/);
  assert.deepEqual(text.split("\n").filter(s => s.startsWith("| S")), [
    "| S0（#8） | 5 / 5 |", "| S1（#9） | 1 / 4 |", "| S2a（#10） | 0 / 2 |", "| S2b（#11） | 0 / 2 |",
    "| S2c（#12） | 0 / 2 |", "| S3（#13） | 0 / 3 |", "| S4（#14） | 0 / 3 |", "| S5（#15） | 1 / 3 |", "| S6（#16） | 0 / 3 |",
  ]);
  assert.deepEqual(writes, ["POST issues", "pin"]);
});

test("a pin failure is recoverable and the next refresh rewrites only the same bot Issue", () => {
  const { api, issues, writes, body } = board();
  assert.throws(() => updateRoadmap((method, path, data) => {
    if (path === "graphql") throw new Error("pin unavailable");
    return api(method, path, data);
  }), /pin unavailable/);
  updateRoadmap(api);
  issues.push({ number: 205, state: "open", milestone: { number: 7 } });
  updateRoadmap(api);
  assert.match(body(), /開いている Issue.*は 2 件/);
  assert.deepEqual(writes, ["POST issues", "PATCH issues/204", "pin", "PATCH issues/204"]);
});

test("an incomplete snapshot or ambiguous ownership never overwrites a roadmap", () => {
  for (const problem of ["missing parent", "missing marker", "duplicate"]) {
    const { api, issues, writes } = board();
    const bot = { title: "ロードマップ", user: { login: "github-actions[bot]" }, body: "<!-- whyline:roadmap -->" };
    if (problem === "missing parent") issues.shift();
    if (problem === "missing marker") issues.push({ ...bot, body: "手書き" });
    if (problem === "duplicate") issues.push(bot, bot);
    assert.throws(() => updateRoadmap(api), /親 Issue|特定できません/);
    assert.deepEqual(writes, []);
  }
});

test("later Issue pages and the child list fallback exclude pull requests", () => {
  const { api, issues, body } = board();
  issues[0] = { number: 8, state: "closed", milestone: { number: 1 } };
  while (issues.length < 100) issues.push({ number: 1000 + issues.length, state: "open", milestone: null });
  issues.push({ number: 206, state: "open", milestone: { number: 7 } },
    { number: 207, state: "open", milestone: { number: 7 }, pull_request: {} });
  updateRoadmap((method, path, data) => {
    if (method === "GET" && path === "issues/8/sub_issues?per_page=100&page=1") {
      return [{ state: "closed" }, { state: "open" }, { state: "closed", pull_request: {} }];
    }
    return api(method, path, data);
  });
  assert.match(body(), /開いている Issue.*は 2 件/);
  assert.ok(body().includes("| S0（#8） | 1 / 2 |"));
});

test("a bot PR with the same title and marker is never the target of an Issue update", () => {
  const { api, issues, writes } = board();
  issues.push({ number: 440, pull_request: {}, state: "open", milestone: null,
    title: "ロードマップ", body: "<!-- whyline:roadmap -->", user: { login: "github-actions[bot]" } });
  updateRoadmap(api);
  updateRoadmap(api);
  assert.deepEqual(writes, ["POST issues", "pin", "PATCH issues/204"]);
});

test("only main pushes and the daily schedule can run the roadmap, without pull request permissions", () => {
  const dir = join(import.meta.dirname, "../.github/workflows");
  const workflows = readdirSync(dir).filter(file => /\.ya?ml$/.test(file)
    && /dev\/roadmap-|publish-roadmap/.test(readFileSync(join(dir, file), "utf8")));
  assert.deepEqual(workflows, ["roadmap.yml"]);
  const sources = requiredSources();
  assert.equal(sources.has("roadmap"), false);
  for (const { source } of sources.values()) assert.ok(!source.startsWith("roadmap.yml/"));
  const workflow = readYaml(join(dir, "roadmap.yml"), "roadmap.yml");
  assert.deepEqual(workflow.on, { push: { branches: ["main"] }, schedule: [{ cron: "23 22 * * *" }] });
  assert.deepEqual(workflow.permissions, {});
  const jobs = workflow.jobs as Record<string, { if: string; permissions: unknown; steps: { with?: unknown; run?: string }[] }>;
  assert.deepEqual(Object.keys(jobs), ["update-issue"]);
  const job = jobs["update-issue"];
  assert.equal(job.if, "github.repository == 'hyt-sasaki/whyline' && github.ref == 'refs/heads/main'");
  assert.deepEqual(job.permissions, { contents: "read", issues: "write" });
  assert.deepEqual(job.steps[0].with, { ref: "refs/heads/main", "persist-credentials": false });
  assert.deepEqual(job.steps.filter(s => s.run).map(s => s.run), ["node dev/roadmap-issue.ts"]);
});

test("the CLI refuses PR events, other branches and other repositories before calling GitHub", () => {
  const env = { PATH: "", GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: repo, GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "push" };
  for (const change of [{ GITHUB_EVENT_NAME: "pull_request" }, { GITHUB_EVENT_NAME: "pull_request_target" },
    { GITHUB_EVENT_NAME: "workflow_dispatch" }, { GITHUB_REF: "refs/heads/other" }, { GITHUB_REPOSITORY: "other/fork" }]) {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "roadmap-issue.ts")],
      { env: { ...env, ...change }, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /固定 Issue の更新は main の push と定時/);
  }
});
