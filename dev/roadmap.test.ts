import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readYaml, requiredSources } from "../.github/workflows/required-checks.ts";
import { repo, type Api } from "./roadmap-github.ts";
import { updateRoadmap } from "./roadmap-issue.ts";
import { checkIssue, checkPull, references } from "./roadmap-pr.ts";

const sha = "a".repeat(40);
function pull(number: number, body: string, milestone: number | null = null, head = number.toString(16).padStart(40, "0")) {
  return { number, body, state: "open", milestone: milestone ? { number: milestone } : null,
    base: { ref: "main", repo: { full_name: repo } }, head: { sha: head, repo: { full_name: "other/fork" } } };
}

function fixture(...pulls: ReturnType<typeof pull>[]) {
  const issues = new Map<number, number | null>([[124, 7], [122, 7], [113, 1]]);
  const changes: unknown[] = [];
  const statuses: string[] = [];
  const reports: { sha: string; state: string; description: string }[] = [];
  const knownHeads = new Set(pulls.map(pr => pr.head.sha));
  const api: Api = (method, path, body) => {
    if (method === "POST") {
      const head = path.slice("statuses/".length);
      assert.ok(path.startsWith("statuses/") && (knownHeads.has(head) || pulls.some(p => p.head.sha === head)));
      const status = body as { context: string; state: string; description: string };
      assert.equal(status.context, "roadmap");
      statuses.push(status.state);
      reports.push({ sha: head, state: status.state, description: status.description });
      return {};
    }
    if (path === "pulls?state=open&base=main&per_page=100&page=1") return structuredClone(pulls);
    const number = Number(path.split("/")[1]);
    const pr = pulls.find(p => p.number === number);
    if (method === "PATCH") {
      assert.ok(pr);
      assert.equal(path, `issues/${number}`);
      changes.push(body);
      pr.milestone = { number: (body as { milestone: number }).milestone };
      return pr;
    }
    if (path.startsWith("pulls/")) return structuredClone(pr);
    if (!issues.has(number)) throw new Error("Issue を確認してください。");
    const target = issues.get(number);
    return { number, milestone: target ? { number: target } : null };
  };
  return { api, issues, changes, statuses, reports, pulls };
}

test("only closing keywords in prose link an issue, including mixed case and repeated references", () => {
  assert.deepEqual(references(null), []);
  assert.deepEqual(references("`<!--`\n```\n<!--\n```\nCloses #124"), [124]);
  assert.deepEqual(references([
    "Closes #124, FIXES: #122; Resolves hyt-sasaki/whyline#113", "Fixes #124", "#5", "discloses #6",
    "`Closes #7`", "<!--", "Fixes #8", "-->", "```md", "Resolves #9", "```", "~~~", "Fixes #10", "~~~",
    "$(exit 1)", "${${ github.token }}", "::error::text", "Fixes other/project#1",
  ].join("\r\n")), [124, 122, 113]);
});

test("Closes #124 copies the milestone, fails on removal and recovers on the Issue event", () => {
  const pr = pull(200, "Closes #124");
  const { api, issues, changes, statuses } = fixture(pr, pull(201, "Closes #113"));
  checkPull(api, 200, "workflow");
  assert.deepEqual(pr.milestone, { number: 7 });
  issues.set(124, null);
  assert.throws(() => checkIssue(api, 124), /#200/);
  issues.set(124, 7);
  checkIssue(api, 124);
  assert.deepEqual(changes, [{ milestone: 7 }]);
  assert.deepEqual(statuses, ["pending", "success", "pending", "failure", "pending", "success"]);
});

test("a linked Issue overrides the PR, and a direct milestone only works without closing references", () => {
  const { api, changes, statuses } = fixture(pull(201, "Fixes #122\nResolves #124", 1), pull(202, "See #113", 7));
  checkPull(api, 201, "preview");
  assert.deepEqual([changes, statuses], [[], []]);
  checkPull(api, 201, "workflow");
  checkPull(api, 202, "workflow");
  assert.deepEqual(changes, [{ milestone: 7 }]);
  assert.deepEqual(statuses, ["pending", "success", "pending", "success"]);
});

test("missing, unreadable or conflicting Issue milestones fail with a fix, even with a PR milestone", () => {
  const { api, issues, changes, statuses } = fixture(
    pull(201, ""), pull(202, "Fixes #113\nCloses #124", 7), pull(203, "Fixes #122", 7), pull(204, "Closes #404", 7),
  );
  issues.set(122, null);
  assert.throws(() => checkPull(api, 201, "workflow"), /Closes #番号.*PR にマイルストーン/);
  assert.throws(() => checkPull(api, 202, "workflow"), /#113.*#124.*PR を分けて/);
  assert.throws(() => checkPull(api, 203, "workflow"), /#122.*M1〜M6.*開発者体験/);
  assert.throws(() => checkPull(api, 204, "workflow"), /確認/);
  assert.deepEqual(changes, []);
  assert.deepEqual(statuses, Array(4).fill(["pending", "failure"]).flat());
});

test("an Issue edit rechecks all related PRs, including those after a failed check and on later pages", () => {
  const first = pull(201, "Fixes #113\nCloses #124");
  const last = pull(202, "Fixes #124");
  const { api, changes, statuses } = fixture(first, last);
  const pages: Api = (method, path, body) => {
    if (path.startsWith("pulls?")) return structuredClone(path.endsWith("page=1")
      ? [first, ...Array.from({ length: 99 }, (_, i) => pull(300 + i, "Closes #113"))] : [last]);
    return api(method, path, body);
  };
  assert.throws(() => checkIssue(pages, 124), /#201/);
  assert.deepEqual(changes, [{ milestone: 7 }]);
  assert.deepEqual(statuses, ["pending", "failure", "pending", "success"]);
});

test("a passing PR cannot overwrite the failure of another PR on the same head, in either order", () => {
  for (const reverse of [false, true]) {
    const linked = pull(159, "Closes #124", 7, sha);
    const direct = pull(200, "", 1, sha);
    const { api, issues, changes, statuses, reports } = fixture(...(reverse ? [direct, linked] : [linked, direct]));
    issues.set(124, null);
    for (const number of [159, 200]) {
      assert.throws(() => checkPull(api, number, "workflow"), /PR #159.*Issue #124.*付けて/);
      assert.match(reports.at(-1)!.description, /PR #159.*Issue #124.*付けて/);
    }
    assert.deepEqual(statuses, ["pending", "failure", "pending", "failure"]);
    assert.deepEqual(changes, []);
    issues.set(124, 7);
    checkIssue(api, 124);
    assert.deepEqual(statuses.slice(-2), ["pending", "success"]);
    assert.equal(direct.milestone?.number, 1);
  }
});

test("one shared status covers independent copies and unrelated siblings on Issue events", () => {
  const a = pull(201, "Fixes #124", 1, sha);
  const b = pull(202, "Resolves #113", 7, sha);
  const c = pull(203, "Closes #124", 7, sha);
  const { api, issues, statuses, reports } = fixture(a, b, c);
  checkIssue(api, 124);
  assert.deepEqual([a, b, c].map(pr => pr.milestone?.number), [7, 1, 7]);
  assert.deepEqual(statuses, ["pending", "success"]);
  assert.match(reports.at(-1)!.description, /3 件すべて/);
  issues.set(113, null);
  assert.throws(() => checkIssue(api, 124), /PR #202.*Issue #113/);
  assert.deepEqual(statuses, ["pending", "success", "pending", "failure"]);
});

test("closed, reopened and retargeted PRs recheck only the remaining main group", () => {
  const valid = pull(201, "Closes #124", 7, sha);
  const other = pull(202, "", null, sha);
  const { api, statuses } = fixture(valid, other);
  const check = () => checkPull(api, 202, "workflow", [sha]);
  assert.throws(check, /PR #202.*Closes/);
  other.state = "closed";
  check();
  other.state = "open";
  assert.throws(check, /PR #202.*Closes/);
  other.base.ref = "release";
  check();
  other.base.ref = "main";
  assert.throws(check, /PR #202.*Closes/);
  assert.deepEqual(statuses, ["pending", "failure", "pending", "success", "pending", "failure",
    "pending", "success", "pending", "failure"]);
  valid.state = other.state = "closed";
  check();
  assert.equal(statuses.length, 10);
});

test("synchronize rechecks both heads even when the PR on the new head fails", () => {
  const valid = pull(201, "Closes #124", 7, sha);
  const moving = pull(202, "", null, sha);
  const { api, reports } = fixture(valid, moving);
  const next = "d".repeat(40);
  moving.head.sha = next;
  assert.throws(() => checkPull(api, 202, "workflow", [next, sha]), /PR #202/);
  assert.deepEqual(reports.map(r => [r.sha, r.state]),
    [[next, "pending"], [next, "failure"], [sha, "pending"], [sha, "success"]]);
});

test("a new, removed, replaced or edited sibling during a copy prevents success", () => {
  for (const change of ["added", "removed", "replaced", "edited", "issue"]) {
    const a = pull(201, "Closes #124", 7, sha);
    const b = pull(202, "Fixes #113", null, sha);
    const { api, issues, statuses, pulls } = fixture(a, b);
    const race: Api = (method, path, body) => {
      const result = api(method, path, body);
      if (method === "PATCH") {
        if (change === "added") pulls.push(pull(203, "", null, sha));
        if (change === "removed") a.state = "closed";
        if (change === "replaced") pulls[0] = pull(203, a.body, 7, sha);
        if (change === "edited") a.body = "Fixes #113";
        if (change === "issue") issues.set(124, null);
      }
      return result;
    };
    assert.throws(() => checkPull(race, 201, "workflow"), /検査中|PR #201.*#124/);
    assert.deepEqual(statuses, ["pending", "failure"]);
  }
});

test("a second-page sibling cannot be skipped or treated as a different head", () => {
  const a = pull(201, "Closes #124", 7, sha);
  const b = pull(202, "", null, sha);
  const { api, statuses } = fixture(a, b);
  const pages: Api = (method, path, body) => {
    if (path.startsWith("pulls?")) return path.endsWith("page=1")
      ? [a, ...Array.from({ length: 99 }, (_, i) => pull(300 + i, ""))] : [b];
    return api(method, path, body);
  };
  assert.throws(() => checkPull(pages, 201, "workflow"), /PR #202.*Closes/);
  assert.deepEqual(statuses, ["pending", "failure"]);
});

test("recheck the membership after the last Issue read and reject overlapping pages", () => {
  for (const change of ["new sibling", "duplicate page", "source changed"]) {
    const first = pull(201, "Closes #124", 7, sha);
    const { api, pulls, issues, statuses } = fixture(first);
    let reads = 0;
    const race: Api = (method, path, body) => {
      if (path === "issues/124" && ++reads === 2) {
        if (change === "new sibling") pulls.push(pull(202, "", null, sha));
        if (change === "duplicate page") pulls.push(first);
        if (change === "source changed") issues.set(124, 1);
      }
      return api(method, path, body);
    };
    assert.throws(() => checkPull(race, 201, "workflow"), /検査中/);
    assert.deepEqual(statuses, ["pending", "failure"]);
  }
});

test("a concurrent PR change and a silently ignored PATCH cannot produce success", () => {
  for (const mode of ["head", "body", "ignored"]) {
    const pr = pull(200, "Closes #124");
    const { api, changes, statuses } = fixture(pr);
    const race: Api = (method, path, body) => {
      if (path === "issues/124" && mode === "head") pr.head.sha = "b".repeat(40);
      if (path === "issues/124" && mode === "body") pr.body = "Fixes #113";
      if (method === "PATCH" && mode === "ignored") return pr;
      return api(method, path, body);
    };
    assert.throws(() => checkPull(race, 200, "workflow"), /検査中|反映されません/);
    assert.deepEqual(changes, []);
    assert.deepEqual(statuses, ["pending", "failure"]);
  }
});

test("a milestone changed during the copy cannot leave a green status", () => {
  const { api, issues, statuses } = fixture(pull(200, "Closes #124"));
  const race: Api = (method, path, body) => {
    if (method === "PATCH") issues.set(124, null);
    return api(method, path, body);
  };
  assert.throws(() => checkPull(race, 200, "workflow"), /#124.*マイルストーンがありません/);
  assert.deepEqual(statuses, ["pending", "failure"]);
});

test("only a clean, matching initial PR head can publish locally, using the normal check", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-roadmap-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "repo");
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  const commit = () => git("-c", "user.name=Test", "-c", "user.email=test@example.invalid",
    "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "--allow-empty", "-qm", "fixture");
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  commit();
  const base = git("rev-parse", "HEAD");
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  writeFileSync(join(root, ".github/workflows/pr.yml"), "name: fixture\n");
  git("add", ".github/workflows/pr.yml");
  commit();
  const head = git("rev-parse", "HEAD");
  const log = join(dir, "writes");
  writeFileSync(join(dir, "gh"), `#!/bin/sh
set -eu
case "$5:$6" in
  GET:*/pulls/200) printf '%s' "$PULL" ;;
  GET:*/pulls?state=open*) printf '%s' "$OPEN" ;;
  GET:*/issues/124) printf '%s' '{"number":124,"milestone":{"number":7}}' ;;
  POST:*/statuses/${head}) cat >> "$LOG"; echo >> "$LOG"; echo '{}' ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
  const run = (publish: boolean, local = head, target = base, owner = repo, shared = false) => {
    const pr = { ...pull(200, "Closes #124", 7), head: { sha: local, repo: { full_name: owner } },
      base: { ref: "main", sha: target, repo: { full_name: repo } } };
    const open = shared ? [pr, pull(201, "Closes #124", null, head)] : [pr];
    return spawnSync(process.execPath, [join(import.meta.dirname, "roadmap-pr.ts"), "--pr", "200", ...(publish ? ["--publish"] : [])],
      { cwd: root, encoding: "utf8", env: { PATH: dir + ":" + process.env.PATH, PULL: JSON.stringify(pr), OPEN: JSON.stringify(open), LOG: log, HOME: dir } });
  };
  assert.equal(run(false).status, 0);
  assert.equal(run(true, sha).status, 1);
  assert.equal(run(true, head, head).status, 1);
  assert.equal(run(true, head, base, "other/fork").status, 1);
  assert.equal(run(false, head, base, repo, true).status, 1);
  assert.equal(existsSync(log), false);
  const duplicate = run(true, head, base, repo, true);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /同じ head.*閉じる.*別のコミット/);
  const ok = run(true);
  assert.equal(ok.status, 0, ok.stderr);
  writeFileSync(join(root, ".github/workflows/pr.yml"), "changed");
  assert.equal(run(true).status, 1);
  const states = readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line).state);
  assert.deepEqual(states, ["pending", "failure", "pending", "success"]);
});

const day = 86_400_000;
const now = Date.parse("2026-12-20T12:00:00Z");
function board() {
  // #8〜#16 の Sub-issues。S2 は a、b、c の 3 件。
  const slices = [[5, 5], [1, 4], [0, 2], [0, 2], [0, 2], [0, 3], [0, 3], [1, 3], [0, 3]];
  const parents = slices.map(([completed, total], i) => ({
    number: 8 + i, state: i ? "open" : "closed", milestone: { number: 1 }, sub_issues_summary: { completed, total },
  }));
  const merged = (number: number | null, age: number) => ({
    merged_at: new Date(now - age * day).toISOString(), updated_at: new Date(now).toISOString(),
    milestone: number ? { number } : null,
  });
  const pulls = [merged(1, 0), merged(6, 6), merged(7, 7), merged(7, 14), merged(7, 15),
    merged(null, 3), { ...merged(7, 2), merged_at: null }];
  const issues: unknown[] = [...parents, { number: 124, state: "open", milestone: { number: 7 } },
    { ...parents[0], number: 201, pull_request: {} }, { number: 202, pull_request: {}, state: "open", milestone: { number: 7 } },
    { number: 203, title: "ロードマップ", user: { login: "stranger" }, body: "<!-- whyline:roadmap -->" }];
  const writes: string[] = [];
  let pinned = false;
  let body = "";
  const api: Api = (method, path, data) => {
    if (method === "GET") {
      if (path.startsWith("issues?")) return issues;
      if (path.startsWith("milestones?")) return Array.from({ length: 7 }, (_, i) => ({ number: i + 1 }));
      assert.match(path, /^pulls\?state=closed&sort=updated&direction=desc/);
      return pulls;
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
  assert.match(text, /^> \*\*開発者体験で 7 日以上/);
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
  pulls.push({ ...pulls[0], milestone: { number: 7 } });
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

test("only the trusted PR workflow publishes the required status, and board updates cannot run for PRs", () => {
  const workflow = (file: string) => readYaml(join(import.meta.dirname, "../.github/workflows", file), file);
  const pr = workflow("pr.yml");
  assert.deepEqual(pr.on, {
    pull_request_target: { types: ["opened", "closed", "reopened", "synchronize", "edited", "milestoned", "demilestoned"] },
    issues: { types: ["milestoned", "demilestoned"] },
  });
  assert.deepEqual(requiredSources().get("roadmap"), { kind: "commit_status_from", source: "pr.yml/publish-roadmap" });
  const job = (pr.jobs as Record<string, { if: string; permissions: unknown; steps: { with?: unknown; run?: string }[] }>)["publish-roadmap"];
  assert.match(job.if, /github\.event\.pull_request\.base\.ref == 'main'/);
  assert.match(job.if, /github\.event\.changes\.base\.ref\.from == 'main'/);
  assert.deepEqual(job.permissions, { contents: "read", issues: "read", "pull-requests": "write", statuses: "write" });
  assert.deepEqual(job.steps[0].with, { ref: "${{ github.sha }}", "persist-credentials": false });
  assert.deepEqual(job.steps.filter(s => s.run).map(s => s.run), ["node dev/roadmap-pr.ts"]);
  const board = workflow("roadmap.yml");
  assert.deepEqual(Object.keys(board.on as object).sort(), ["push", "schedule"]);
});
