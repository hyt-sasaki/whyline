import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readYaml, requiredSources } from "../.github/workflows/required-checks.ts";
import { repo, type Api } from "./roadmap-github.ts";
import { updateRoadmap } from "./roadmap-issue.ts";

const day = 86_400_000;
const now = Date.parse("2026-12-20T12:00:00Z");
function closed(number: number, milestone: number | null, age: number | null) {
  return {
    number, merged_at: age === null ? null : new Date(now - age).toISOString(),
    updated_at: new Date(now).toISOString(), milestone: milestone ? { number: milestone } : null,
  };
}

function board() {
  // #8〜#16 の Sub-issues。S2 は a、b、c の 3 件。
  const slices = [[5, 5], [1, 4], [0, 2], [0, 2], [0, 2], [0, 3], [0, 3], [1, 3], [0, 3]];
  const parents = slices.map(([completed, total], i) => ({
    number: 8 + i, state: i ? "open" : "closed", milestone: { number: 1 }, sub_issues_summary: { completed, total },
  }));
  const pulls = [closed(301, 1, 0), closed(302, 6, 6 * day), closed(303, 7, 7 * day),
    closed(304, 7, 14 * day), closed(305, 7, 15 * day), closed(306, null, 3 * day), closed(307, 7, null)];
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
      assert.match(path, /^pulls\?state=closed&sort=updated&direction=desc/);
      return pulls.slice(100 * (page - 1), 100 * page);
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
  return { api, issues, pulls, writes, body: () => body };
}

test("the roadmap counts only Issues, all nine slices, and merges in the two distinct windows", () => {
  const { api, body, writes } = board();
  updateRoadmap(api, now);
  const text = body();
  assert.match(text, /^## マイルストーンがない PR\n/);
  assert.match(text, /^> \*\*開発者体験で 7 日以上/m);
  assert.ok(text.indexOf("開発者体験で 7 日以上") < text.indexOf("直近 14 日にマージした PR"));
  assert.match(text, /本機能 \| 2 件 \| 2 件/);
  assert.match(text, /開発者体験 \| 2 件 \| 0 件/);
  assert.match(text, /マイルストーンがない PR が 1 件/);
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
  const { api, pulls, writes, body } = board();
  assert.throws(() => updateRoadmap((method, path, data) => {
    if (path === "graphql") throw new Error("pin unavailable");
    return api(method, path, data);
  }, now), /pin unavailable/);
  updateRoadmap(api, now);
  pulls.push(closed(308, 7, 7 * day - 1));
  updateRoadmap(api, now);
  assert.doesNotMatch(body(), /7 日以上/);
  assert.deepEqual(writes, ["POST issues", "PATCH issues/204", "pin", "PATCH issues/204"]);
});

test("an incomplete snapshot or ambiguous ownership never overwrites a roadmap", () => {
  for (const problem of ["missing parent", "missing marker", "duplicate"]) {
    const { api, issues, writes } = board();
    const bot = { title: "ロードマップ", user: { login: "github-actions[bot]" }, body: "<!-- whyline:roadmap -->" };
    if (problem === "missing parent") issues.shift();
    if (problem === "missing marker") issues.push({ ...bot, body: "手書き" });
    if (problem === "duplicate") issues.push(bot, bot);
    assert.throws(() => updateRoadmap(api, now), /親 Issue|特定できません/);
    assert.deepEqual(writes, []);
  }
});

function missing(body: string) {
  return body.split("## マージした PR")[0].trim();
}

test("the first section links only open and recently merged PRs without milestones", () => {
  const { api, issues, pulls, body, writes } = board();
  const open = { number: 401, pull_request: {}, state: "open", milestone: null,
    title: "@everyone [bad](https://example.invalid)", body: "Closes #124" };
  issues.push(open, { ...open, number: 402, draft: true }, { ...open, number: 403, milestone: { number: 8 } },
    { ...open, number: 404, state: "closed" }, { number: 405, state: "open", milestone: null });
  pulls.push(closed(406, null, day / 2), closed(407, 8, day / 2), closed(408, null, null));
  updateRoadmap(api, now);
  assert.deepEqual(missing(body()).split("\n"), [
    "## マイルストーンがない PR", "",
    `- 開いている PR（2 件）　[#402](https://github.com/${repo}/pull/402)、[#401](https://github.com/${repo}/pull/401)`,
    `- 直近 24 時間にマージした PR（1 件）　[#406](https://github.com/${repo}/pull/406)`, "",
    "各 PR を開き、該当するマイルストーンを付けてください。",
  ]);
  assert.doesNotMatch(body(), /@everyone|example\.invalid|Closes/);
  assert.equal(open.milestone, null);
  assert.deepEqual(writes, ["POST issues", "pin"]);
});

test("the 24-hour window includes both endpoints and uses merged_at, not the last update", () => {
  const { api, pulls, body } = board();
  pulls.push(closed(410, null, -1), closed(411, null, 0), closed(412, null, day - 1),
    closed(413, null, day), closed(414, null, day + 1), closed(415, null, null), closed(416, 1, day));
  updateRoadmap(api, now);
  assert.deepEqual(missing(body()).match(/#\d+/g), ["#413", "#412", "#411"]);
  assert.match(body(), /本機能 \| 3 件 \| 3 件/);
  assert.match(body(), /マイルストーンがない PR が 5 件/);
});

test("a later refresh removes resolved entries without changing any PR", () => {
  const { api, issues, pulls, body, writes } = board();
  const open = { number: 420, state: "open", pull_request: {}, milestone: null as { number: number } | null };
  const merged = closed(421, null, day);
  issues.push(open);
  pulls.push(merged);
  updateRoadmap(api, now);
  assert.match(missing(body()), /#420.*\n.*#421/);
  open.milestone = { number: 7 };
  updateRoadmap(api, now + 1);
  assert.equal(missing(body()), "## マイルストーンがない PR\n\n- 開いている PR（0 件）　なし\n- 直近 24 時間にマージした PR（0 件）　なし");
  assert.equal(merged.milestone, null);
  assert.deepEqual(writes, ["POST issues", "pin", "PATCH issues/204"]);
});

test("both lists include later pages and a PR merged during the read appears only once", () => {
  const { api, issues, pulls, body } = board();
  while (issues.length < 100) issues.push({ number: 1000 + issues.length, state: "open", milestone: null });
  while (pulls.length < 100) pulls.push(closed(2000 + pulls.length, null, null));
  for (const number of [430, 431]) issues.push({ number, pull_request: {}, state: "open", milestone: null });
  pulls.push(closed(431, null, 0));
  updateRoadmap(api, now);
  assert.deepEqual(missing(body()).match(/#\d+/g), ["#430", "#431"]);
});

test("a bot PR with the same title and marker is never the target of an Issue update", () => {
  const { api, issues, writes } = board();
  issues.push({ number: 440, pull_request: {}, state: "open", milestone: null,
    title: "ロードマップ", body: "<!-- whyline:roadmap -->", user: { login: "github-actions[bot]" } });
  updateRoadmap(api, now);
  updateRoadmap(api, now);
  assert.deepEqual(writes, ["POST issues", "pin", "PATCH issues/204"]);
});

test("only main pushes and the daily schedule can run the roadmap, with PRs read-only", () => {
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
  const jobs = workflow.jobs as Record<string, { permissions: unknown; steps: { with?: unknown; run?: string }[] }>;
  assert.deepEqual(Object.keys(jobs), ["update-issue"]);
  const job = jobs["update-issue"];
  assert.deepEqual(job.permissions, { contents: "read", issues: "write", "pull-requests": "read" });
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
