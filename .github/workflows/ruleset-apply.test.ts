import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { githubActionsId, repo, requiredSources } from "./required-checks.ts";
import { test } from "node:test";
import { applyRequiredChecks, confirmSource, type Api } from "./ruleset-apply.ts";

const root = `repos/${repo}`;
const main = `${root}/rules/branches/main`;
const endpoint = `${root}/rulesets/12`;
const pr = { type: "pull_request", parameters: { required_approving_review_count: 1 } };
const check = { context: "check", integration_id: githubActionsId };
const previous = { type: "required_status_checks", parameters: {
  strict_required_status_checks_policy: true, do_not_enforce_on_create: true, required_status_checks: [check],
} };
const ruleset = {
  id: 12, source: repo, source_type: "Repository", target: "branch", enforcement: "active",
  bypass_actors: [{ actor_id: 9, actor_type: "User", bypass_mode: "pull_request" }],
  conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } }, rules: [pr, previous],
};
const item = { ...previous, ruleset_id: 12, ruleset_source: repo, ruleset_source_type: "Repository" };

function stub(checks: Record<string, unknown>[] = [check]) {
  const parameters = { ...previous.parameters, required_status_checks: checks };
  const log: string[] = [];
  const calls: Array<[string, string, unknown]> = [];
  const api: Api = (method, path, body) => {
    calls.push([method, path, body]);
    if (method === "PUT") return {};
    if (path === main) return [{ ...item, parameters }];
    assert.equal(path, endpoint);
    return { ...ruleset, rules: [pr, { ...previous, parameters }] };
  };
  return { log, calls, api, print: (line: string) => log.push(line) };
}

test("no changes are reported and even --yes does not write", () => {
  const { api, calls, log, print } = stub();
  applyRequiredChecks(["check"], true, api, print, () => {});
  assert.deepEqual(log, ["必須チェックに差分はありません。"]);
  assert.deepEqual(calls.map(([method]) => method), ["GET", "GET"]);
});

test("dry run prints the additions and removals without a PUT", () => {
  const { api, calls, log, print } = stub();
  applyRequiredChecks(["cross-review"], false, api, print, () => assert.fail("dry run checked write permission"));
  assert.ok(log.includes(`+ cross-review (integration_id: ${githubActionsId})`));
  assert.ok(log.includes("- check"));
  assert.deepEqual(calls.map(([method]) => method), ["GET", "GET"]);
});

test("--yes preserves the other rule and parameters and submits only the rules array", () => {
  assert.equal(githubActionsId, 15368);
  const { api, calls, print } = stub();
  let confirmed = false;
  applyRequiredChecks(["cross-review", "check"], true, api, print, () => { confirmed = true; });
  assert.ok(confirmed);
  assert.deepEqual(calls, [
    ["GET", main, undefined], ["GET", endpoint, undefined],
    ["GET", main, undefined], ["GET", endpoint, undefined],
    ["PUT", endpoint, { rules: [pr, { type: "required_status_checks", parameters: {
      strict_required_status_checks_policy: true, do_not_enforce_on_create: true,
      required_status_checks: [check, { context: "cross-review", integration_id: githubActionsId }],
    } }] }],
  ]);
});

for (const [label, fields] of [["未指定", {}], ["42", { integration_id: 42 }]] as const) {
  test(`an integration_id of ${label} alone is shown in preview and corrected by --yes`, () => {
    const route = { context: "review-route", extra: "keep", ...fields };
    const names = ["check", "review-route"];
    const preview = stub([route, check]);
    applyRequiredChecks(names, false, preview.api, preview.print, () => assert.fail("dry run checked write permission"));
    assert.deepEqual(preview.log.slice(1, -1), [`~ review-route (integration_id: ${label} → ${githubActionsId})`]);
    assert.deepEqual(preview.calls.map(([method]) => method), ["GET", "GET"]);

    const { api, calls, print } = stub([route, check]);
    applyRequiredChecks(names, true, api, print, () => {});
    assert.deepEqual(calls.map(([method]) => method), ["GET", "GET", "GET", "GET", "PUT"]);
    assert.deepEqual(calls.at(-1), ["PUT", endpoint, { rules: [pr, { ...previous, parameters: {
      ...previous.parameters, required_status_checks: [
        { context: "review-route", extra: "keep", integration_id: githubActionsId }, check,
      ],
    } }] }]);
  });
}

test("additions, removals and corrections are disjoint and keep unrelated check settings", () => {
  const kept = { ...check, extra: true };
  const { api, calls, log, print } = stub([kept, { context: "obsolete" }, { context: "cross-review", integration_id: 42 }]);
  applyRequiredChecks(["check", "cross-review", "review-route"], true, api, print, () => {});
  assert.deepEqual(log.slice(1, -1), [
    `+ review-route (integration_id: ${githubActionsId})`, "- obsolete",
    `~ cross-review (integration_id: 42 → ${githubActionsId})`,
  ]);
  assert.deepEqual(calls.at(-1), ["PUT", endpoint, { rules: [pr, { ...previous, parameters: {
    ...previous.parameters, required_status_checks: [
      kept, { context: "cross-review", integration_id: githubActionsId }, { context: "review-route", integration_id: githubActionsId },
    ],
  } }] }]);
});

test("ambiguity, edits during preview, and an empty registry do not permit a write", () => {
  const { api, calls, print } = stub();
  assert.throws(() => applyRequiredChecks([], true, api, print, () => {}), /空/);
  assert.equal(calls.length, 0);
  assert.throws(() => applyRequiredChecks(["check"], true, () => [item, item], print, () => {}), /1件/);
  let reads = 0;
  assert.throws(() => applyRequiredChecks(["cross-review"], true, (method, path, body) => {
    assert.equal(method, "GET");
    if (path === endpoint && ++reads === 2) return { ...ruleset, updated_at: "new" };
    return api(method, path, body);
  }, print, () => {}), /変わりました/);
});

test("a new PR check fails the real comparison until an administrator applies that PR head", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-ruleset-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const workflows = join(dir, ".github", "workflows");
  mkdirSync(workflows, { recursive: true });
  for (const file of ["check-workflows.ts", "required-checks.ts"]) {
    cpSync(join(import.meta.dirname, file), join(workflows, file));
  }
  writeFileSync(join(workflows, "check.yml"), "on: pull_request\njobs:\n  check: {}\n  new-gate: {}\n");
  const registryFile = join(workflows, "..", "required-checks.yml");
  writeFileSync(registryFile, "check: { job: check.yml/check }\nnew-gate: { job: check.yml/new-gate }\n");
  const rules = join(dir, "rules.json");
  let active = ruleset.rules;
  const compare = () => {
    writeFileSync(rules, JSON.stringify(active));
    const run = spawnSync(process.execPath, [join(workflows, "check-workflows.ts"), "--rules", rules], { encoding: "utf8" });
    assert.ifError(run.error);
    return run;
  };
  const local = "a".repeat(40);
  let remote = "b".repeat(40);
  let writes = 0;
  const api: Api = (method, path, body) => {
    if (method === "PUT") {
      assert.equal(path, endpoint);
      active = (body as { rules: typeof active }).rules;
      writes++;
      return {};
    }
    if (path === endpoint) return { ...ruleset, rules: active };
    if (path === main) return [item];
    assert.equal(path, `${root}/pulls/24`);
    return { state: "open", base: { ref: "main", repo: { full_name: repo } },
      head: { sha: remote, repo: { full_name: repo } } };
  };
  let dirty = "";
  const git = (method: string) => method === "rev-parse" ? local : dirty;
  const apply = () => applyRequiredChecks([...requiredSources(registryFile).keys()], true, api, () => {},
    () => confirmSource(api, git, "24"));
  const before = compare();
  assert.equal(before.status, 1, before.stderr);
  assert.match(before.stderr, /new-gate: .*main の ruleset で必須ではありません/);
  assert.throws(apply, /同じ head/);
  assert.equal(writes, 0);
  remote = local;
  dirty = " M .github/required-checks.yml";
  assert.throws(apply, /未編集/);
  assert.equal(writes, 0);
  dirty = "";
  apply();
  assert.equal(writes, 1);
  const after = compare();
  assert.equal(after.status, 0, after.stderr);
});
