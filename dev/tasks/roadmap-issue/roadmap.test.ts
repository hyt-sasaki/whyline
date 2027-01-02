import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseSync, type Expression } from "oxc-parser";
import { readYaml, requiredSources } from "../../../.github/workflows/required-checks.ts";
import { readCue } from "../../modules/external/cue.ts";
import { repo, type Api } from "../../modules/github/api.ts";
import { hour, issue, responses } from "../../modules/github/sample.ts";
import { underway, updateRoadmap } from "./issue.ts";
import { pages, pinnedIssue } from "../../modules/roadmap/public.ts";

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
      if (path.startsWith("milestones?")) return Array.from({ length: 8 }, (_, i) => ({ number: i + 1 }));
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

test("ロードマップには Issue の進みだけを、7 つのマイルストーン、9 つのスライス、開発者体験に分けて載せる", () => {
  const { api, body, writes } = board();
  updateRoadmap(api);
  const text = body();
  assert.deepEqual(text.match(/^#{2,3} .+$/gm), ["## 本機能", "### M1 のスライス", "## 開発者体験"]);
  assert.doesNotMatch(text, /マージ|\/pull\/|24 時間|14 日間|7 日以上/);
  assert.ok(text.endsWith("<!-- whyline:roadmap -->"));
  const goal = readCue(["ledger/goals.cue", "-e", 'nodes["GOAL-9bj3"]']) as { status: string; due?: string };
  assert.ok(text.includes(`GOAL-9bj3） | ${goal.status} | 1 / 9 | ${goal.due ?? "未定"}`));
  assert.deepEqual([...text.matchAll(/\[(M[\d.]+)\]\(\S+\/milestone\/(\d)\)/g)].map(m => m.slice(1)),
    [["M1", "1"], ["M1.5", "8"], ["M2", "2"], ["M3", "3"], ["M4", "4"], ["M5", "5"], ["M6", "6"]]);
  assert.doesNotMatch(text, /GOAL-4k7m/);
  assert.match(text, /開いている Issue.*は 1 件/);
  assert.deepEqual(text.split("\n").filter(s => s.startsWith("| S")), [
    "| S0（#8） | 5 / 5 |", "| S1（#9） | 1 / 4 |", "| S2a（#10） | 0 / 2 |", "| S2b（#11） | 0 / 2 |",
    "| S2c（#12） | 0 / 2 |", "| S3（#13） | 0 / 3 |", "| S4（#14） | 0 / 3 |", "| S5（#15） | 1 / 3 |", "| S6（#16） | 0 / 3 |",
  ]);
  assert.deepEqual(writes, ["POST issues", "pin"]);
});

test("ロードマップの最初の文には、進行中の目的の件数と、あれば期日だけを書き、終わった目的と始めていない目的は書かない", () => {
  const stage = (code: string, status: string, due: string) =>
    ({ code, goal: { status, title: "" }, due, closed: 2, total: 3 }) as Parameters<typeof underway>[0][number];
  const later = stage("M2", "planned", "未定");
  assert.equal(underway([stage("M1", "active", "2027-01-09"), stage("M1.5", "planned", "未定"), later]),
    "M1 では 3 件のうち 2 件が閉じました。期日は 2027-01-09 です。");
  assert.equal(underway([stage("M1", "done", "2027-01-09"), stage("M1.5", "active", "未定"), later]),
    "M1.5 では 3 件のうち 2 件が閉じました。");
  assert.equal(underway([stage("M1", "done", "2027-01-09"), later]), "");
});

test("ロードマップの Issue のピン留めに失敗しても、次の更新でピン留めし直し、同じ Issue だけを書き換える", () => {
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

test("親 Issue が足りないとき、書き換える Issue が 1 件に決まらないときは、何も書き込まない", () => {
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

test("Issue の 2 ページ目も、別に取得した子の一覧も、PR を除いて数える", () => {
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

test("同じ題名と印を持つ bot の PR があっても、書き換えるのは Issue だけ", () => {
  const { api, issues, writes } = board();
  issues.push({ number: 440, pull_request: {}, state: "open", milestone: null,
    title: "ロードマップ", body: "<!-- whyline:roadmap -->", user: { login: "github-actions[bot]" } });
  updateRoadmap(api);
  updateRoadmap(api);
  assert.deepEqual(writes, ["POST issues", "pin", "PATCH issues/204"]);
});

// Actions の式をコードとして実行せず、ここで使う参照・比較・論理演算だけを例に当てる。
function condition(source: string) {
  assert.equal(typeof source, "string");
  const code = source.trim().replace(/^\$\{\{([\s\S]+)\}\}$/, "$1");
  const { program, errors } = parseSync("condition.js", code, { preserveParens: false });
  assert.deepEqual(errors, []);
  const [statement] = program.body;
  assert.ok(program.body.length === 1 && statement.type === "ExpressionStatement");
  return (github: object) => {
    function value(node: Expression): unknown {
      if (node.type === "Identifier" && node.name === "github") return github;
      if (node.type === "Literal") return node.value;
      if (node.type === "MemberExpression") {
        const parent = value(node.object) as Record<string, unknown> | undefined;
        const key = node.computed ? String(value(node.property)) : node.property.name;
        return parent && Object.hasOwn(parent, key) ? parent[key] : undefined;
      }
      if (node.type === "LogicalExpression") {
        if (node.operator === "&&") return value(node.left) && value(node.right);
        if (node.operator === "||") return value(node.left) || value(node.right);
      }
      if (node.type === "UnaryExpression" && node.operator === "!") return !value(node.argument);
      if (node.type === "BinaryExpression" && (node.operator === "==" || node.operator === "!=")) {
        const fold = (v: unknown) => typeof v === "string" ? v.toLowerCase() : v;
        const equal = fold(value(node.left)) === fold(value(node.right));
        return node.operator === "==" ? equal : !equal;
      }
      assert.fail("未対応の式: " + code.slice(node.start, node.end));
    }
    return value(statement.expression);
  };
}

type Step = { if?: string; with?: unknown; env?: unknown; run?: string; uses?: string };
type Job = { if: string; permissions?: unknown; needs?: string; steps: Step[] };
const main = { repository: "hyt-sasaki/whyline", ref: "refs/heads/main" };

function checkFailureHandling(jobs: Record<string, Job>) {
  for (const [id, job] of Object.entries(jobs)) {
    for (const [index, item] of [job, ...job.steps].entries()) {
      const where = index === 0 ? id : `${id} step ${index}`;
      assert.ok(!Object.hasOwn(item, "continue-on-error"), `${where}: continue-on-error`);
      assert.doesNotMatch(String(item.if ?? ""), /\b(?:always|failure|cancelled)\s*\(\s*\)/i, `${where}: if: ${item.if}`);
    }
  }
}

function checkBuild(steps: Step[], script: string, checkout: object, setup: string[] = []) {
  const actions = steps.filter(s => s.uses?.startsWith("actions/checkout@"));
  assert.deepEqual(actions.map(s => s.with), [{ ref: main.ref, "persist-credentials": false, ...checkout }]);
  assert.match(actions[0].uses!, /^actions\/checkout@[0-9a-f]{40}$/);
  // 版の表示には順番を求めない。生成コマンドの差し替えや別の処理の追加は拒む。
  const commands = steps.flatMap(s => s.run?.trim().split(/\r?\n/) ?? []).map(line => line.trim());
  assert.deepEqual(commands.filter(line => !/^(?:(?:node|mise|git) --version|node -v|cue version)$/.test(line)), [...setup, "node " + script]);
}

test("公開は相互レビュー後、main の check 完了後、Issue、main の push と dispatch、2 時間ごと。権限とコードは job ごとに分離する", () => {
  const dir = join(import.meta.dirname, "../../../.github/workflows");
  const file = "dashboard.yml";
  const workflow = readYaml(join(dir, file), file);
  assert.deepEqual(workflow.permissions, {});
  const triggers = workflow.on as Record<string, unknown>;
  assert.deepEqual(Object.keys(triggers).sort(), ["issues", "push", "schedule", "workflow_dispatch", "workflow_run"]);
  assert.equal(triggers.workflow_dispatch, null);
  assert.deepEqual(triggers.push, { branches: ["main"] });
  const schedule = triggers.schedule as { cron: string }[];
  assert.equal(schedule.length, 1);
  assert.match(schedule[0].cron, /^[0-5]?\d \*\/2 \* \* \*$/);
  const cross = readYaml(join(dir, "cross-review.yml"), "cross-review.yml");
  const check = readYaml(join(dir, "check.yml"), "check.yml");
  assert.equal(cross.name, "相互レビューの判定");
  assert.equal(check.name, "check");
  assert.deepEqual(check.on, { push: { branches: ["main"] }, pull_request: null, workflow_dispatch: null });
  const startsCheck = condition((check.jobs as Record<string, Job>).checks.if);
  const dispatch = { ...main, event_name: "workflow_dispatch" };
  assert.equal(startsCheck(dispatch), true);
  assert.equal(startsCheck({ ...dispatch, ref: "refs/heads/topic" }), false);
  assert.equal(startsCheck({ ...dispatch, repository: "other/fork" }), false);
  assert.equal(startsCheck({ ...main, event_name: "pull_request", ref: "refs/pull/7/merge" }), true);
  const trigger = triggers.workflow_run as { workflows: string[] };
  assert.deepEqual({ ...trigger, workflows: trigger.workflows.toSorted() }, { workflows: [check.name, cross.name], types: ["completed"] });
  for (const { source } of requiredSources().values()) assert.ok(!source.startsWith(file + "/"));

  const jobs = workflow.jobs as Record<string, Job>;
  assert.deepEqual(Object.keys(jobs).sort(), ["build", "deploy", "source"]);
  const { source, build, deploy } = jobs;
  assert.ok(!Object.hasOwn(build, "if"));
  assert.ok(!Object.hasOwn(deploy, "if"));
  checkFailureHandling(jobs);
  assert.equal(source.permissions, undefined);
  const concurrency = workflow.concurrency as { group: string; "cancel-in-progress": boolean };
  assert.equal(concurrency["cancel-in-progress"], false);
  const group = condition(concurrency.group);
  const starts = condition(source.if);
  const guards = source.steps.filter(s => /fork[^]*exit 1/.test(s.run ?? ""));
  assert.equal(guards.length, 1);
  const guard = condition(guards[0].if!);
  const stops = (github: object) => Boolean(guard(github));
  const repository = { id: 7, private: false };
  const head = { id: 7, full_name: main.repository };
  const pr = (id: number) => [{ head: { repo: { id } } }];
  const context = (name: string, event: string, change = {}) => ({
    ...main, event_name: "workflow_run", event: { repository, workflow_run: {
      name, event, head_branch: "main", head_repository: head, pull_requests: pr(7), ...change,
    } },
  });
  const mainChecks = ["push", "workflow_dispatch"];
  for (const event_name of [...mainChecks, "schedule", "issues"]) {
    const good = { ...main, event_name, event: { repository } };
    assert.equal(starts(good), true);
    assert.equal(group(good), "roadmap-pages");
    assert.equal(stops(good), false);
    assert.equal(stops({ ...good, repository: "other/fork" }), true);
    assert.equal(stops({ ...good, ref: "refs/heads/topic" }), true);
    assert.equal(stops({ ...good, event: { repository: { ...repository, private: true } } }), true);
  }

  const reviews = Object.keys(cross.on as object);
  for (const name of [check.name, cross.name, "other"]) {
    for (const event of [...mainChecks, ...reviews]) {
      for (const head_branch of ["main", "topic"]) {
        const github = context(name, event, { head_branch });
        const expected: boolean = name === check.name ? mainChecks.includes(event) && head_branch === "main" :
          name === cross.name && reviews.includes(event);
        assert.equal(starts(github), expected, [name, event, head_branch].join("/"));
        assert.equal(group(github), name === check.name && !mainChecks.includes(event) ? "roadmap-ignored-check" : "roadmap-pages");
      }
    }
  }
  for (const event of [...mainChecks, ...reviews]) {
    const name: string = mainChecks.includes(event) ? check.name : cross.name;
    const run = (change: object): object => context(name, event, change);
    assert.equal(stops(run({})), false, event);
    assert.equal(stops(run({ head_repository: { ...head, full_name: "other/fork" } })), true, event);
    assert.equal(stops(run({ head_repository: { ...head, id: 8 } })), true, event);
    assert.equal(stops(run({ pull_requests: [] })), ![...mainChecks, "issue_comment"].includes(event), event);
    if (event !== "push") assert.equal(stops(run({ pull_requests: pr(8) })), true, event);
    if (event === "issue_comment" || event === "workflow_dispatch") {
      assert.equal(stops(run({ head_branch: "topic", pull_requests: [] })), true);
      assert.equal(stops(run({ head_branch: "topic" })), true);
    }
  }
  assert.equal(build.needs, "source");
  assert.deepEqual(build.permissions, { contents: "read", issues: "read", "pull-requests": "read", statuses: "read", checks: "read" });
  const install = "npm ci --omit=dev --ignore-scripts --no-audit --no-fund";
  checkBuild(build.steps, "dev/tasks/dashboard/dashboard.ts", { "fetch-depth": 0 }, [install]);
  assert.equal(build.steps.find(s => s.run === install)!.env, undefined);
  assert.deepEqual(build.steps.filter(s => s.uses?.startsWith("actions/upload-pages-artifact@")).map(s => s.with), [{ path: "_site" }]);
  assert.equal(deploy.needs, "build");
  assert.deepEqual(deploy.permissions, { pages: "write", "id-token": "write" });
  assert.equal(deploy.steps.length, 1);
  assert.match(deploy.steps[0].uses!, /^actions\/deploy-pages@[0-9a-f]{40}$/);
  assert.doesNotMatch(readFileSync(join(dir, file), "utf8"), /secrets\.|download-artifact|head_sha|head_ref|continue-on-error/);
});

test("ロードマップの workflow は、main への push、手動、毎日の定時だけで動き、PR の権限を持たない", () => {
  const dir = join(import.meta.dirname, "../../../.github/workflows");
  const workflows = readdirSync(dir).filter(file => /\.ya?ml$/.test(file)
    && /dev\/(?:modules\/roadmap|tasks\/roadmap-issue)\/|publish-roadmap/.test(readFileSync(join(dir, file), "utf8")));
  assert.deepEqual(workflows, ["roadmap.yml"]);
  const sources = requiredSources();
  assert.equal(sources.has("roadmap"), false);
  for (const { source } of sources.values()) assert.ok(!source.startsWith("roadmap.yml/"));
  const workflow = readYaml(join(dir, "roadmap.yml"), "roadmap.yml");
  const { schedule, ...triggers } = workflow.on as { schedule: { cron: string }[] };
  assert.deepEqual(triggers, { push: { branches: ["main"] }, workflow_dispatch: null });
  assert.equal(schedule.length, 1);
  assert.match(schedule[0].cron, /^[0-5]?\d 22 \* \* \*$/);
  assert.deepEqual(workflow.permissions, {});
  const jobs = workflow.jobs as Record<string, Job>;
  assert.deepEqual(Object.keys(jobs), ["update-issue"]);
  checkFailureHandling(jobs);
  const job = jobs["update-issue"];
  const starts = condition(job.if);
  assert.equal(starts(main), true);
  assert.equal(starts({ ...main, repository: "other/fork" }), false);
  assert.equal(starts({ ...main, ref: "refs/heads/topic" }), false);
  assert.deepEqual(job.permissions, { contents: "read", issues: "write" });
  checkBuild(job.steps, "dev/tasks/roadmap-issue/issue.ts", {});
});

test("PR、別のブランチ、別のリポジトリから動かすと、GitHub を呼ぶ前に断る", () => {
  const env = { PATH: "", GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: repo, GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "push" };
  for (const change of [{ GITHUB_EVENT_NAME: "pull_request" }, { GITHUB_EVENT_NAME: "pull_request_target" },
    { GITHUB_EVENT_NAME: "workflow_run" }, { GITHUB_REF: "refs/heads/other" }, { GITHUB_REPOSITORY: "other/fork" },
    { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/other" },
    { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: "other/fork" }]) {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "issue.ts")],
      { env: { ...env, ...change }, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /固定 Issue の更新は main の push、定時、workflow_dispatch/);
  }
});

test("固定 Issue は同じ集計を要約して Pages にリンクし、#182 以外には書き込まない", () => {
  const parents = Array.from({ length: 9 }, (_, i) => issue(8 + i, `スライスの親 #${8 + i}`));
  const children = [issue(17, "受け入れテストを足す", 1, "", [], hour("12-08"), hour("12-10")), issue(18, "差分の検査を実装する")];
  const { api, issues } = responses([...parents, ...children,
    { ...issue(182, "ロードマップ", 0, "<!-- whyline:roadmap -->"), user: { login: "github-actions[bot]" } }], [], { 9: [17, 18] });
  const writes: string[] = [];
  const fake: Api = (method, path, body) => {
    if (method === "GET") return api(method, path);
    if (path === "graphql") return { data: { node: { isPinned: true } } };
    writes.push(`${method} ${path}`);
    const markdown = (body as { body: string }).body;
    assert.ok(markdown.startsWith(`[ロードマップを開く](${pages})`));
    assert.match(markdown, /GOAL-9bj3） \| \w+ \| 1 \/ 11 \|/);
    assert.ok(markdown.includes("| S1（#9） | 1 / 2 |"));
    assert.ok(markdown.endsWith("<!-- whyline:roadmap -->"));
    return issues.at(-1);
  };
  updateRoadmap(fake, pinnedIssue);
  issues.at(-1)!.number = 190;
  assert.throws(() => updateRoadmap(fake, pinnedIssue), /特定できません/);
  assert.deepEqual(writes, ["PATCH issues/182"]);
});
