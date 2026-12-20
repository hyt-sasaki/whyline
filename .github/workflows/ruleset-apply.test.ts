import { strict as assert } from "node:assert";
import { test } from "node:test";
import { applyRequiredChecks, type Api } from "./ruleset-apply.ts";

const repo = "hyt-sasaki/whyline";
const root = `repos/${repo}`;
const main = `${root}/rules/branches/main`;
const endpoint = `${root}/rulesets/12`;
const pr = { type: "pull_request", parameters: { required_approving_review_count: 1 } };
const check = { context: "check", integration_id: 42 };
const previous = { type: "required_status_checks", parameters: {
  strict_required_status_checks_policy: true, do_not_enforce_on_create: true, required_status_checks: [check],
} };
const ruleset = {
  id: 12, source: repo, source_type: "Repository", target: "branch", enforcement: "active",
  bypass_actors: [{ actor_id: 9, actor_type: "User", bypass_mode: "pull_request" }],
  conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } }, rules: [pr, previous],
};
const item = { ...previous, ruleset_id: 12, ruleset_source: repo, ruleset_source_type: "Repository" };

function stub() {
  const log: string[] = [];
  const calls: Array<[string, string, unknown]> = [];
  const api: Api = (method, path, body) => {
    calls.push([method, path, body]);
    if (method === "PUT") return {};
    if (path === main) return [item];
    assert.equal(path, endpoint);
    return ruleset;
  };
  return { log, calls, api, print: (line: string) => log.push(line) };
}

test("no changes are reported and even --yes does not write", () => {
  const { api, calls, log, print } = stub();
  applyRequiredChecks(["check"], true, api, print);
  assert.deepEqual(log, ["必須チェックに差分はありません。"]);
  assert.deepEqual(calls.map(([method]) => method), ["GET", "GET"]);
});

test("dry run prints the additions and removals without a PUT", () => {
  const { api, calls, log, print } = stub();
  applyRequiredChecks(["cross-review"], false, api, print);
  assert.ok(log.includes("+ cross-review"));
  assert.ok(log.includes("- check"));
  assert.deepEqual(calls.map(([method]) => method), ["GET", "GET"]);
});

test("--yes preserves the other rule and parameters and submits only the rules array", () => {
  const { api, calls, print } = stub();
  let confirmed = false;
  applyRequiredChecks(["cross-review", "check"], true, api, print, () => { confirmed = true; });
  assert.ok(confirmed);
  assert.deepEqual(calls, [
    ["GET", main, undefined], ["GET", endpoint, undefined],
    ["GET", main, undefined], ["GET", endpoint, undefined],
    ["PUT", endpoint, { rules: [pr, { type: "required_status_checks", parameters: {
      strict_required_status_checks_policy: true, do_not_enforce_on_create: true,
      required_status_checks: [{ context: "check", integration_id: 42 }, { context: "cross-review" }],
    } }] }],
  ]);
});

test("ambiguity, edits during preview, and an empty registry do not permit a write", () => {
  const { api, calls, print } = stub();
  assert.throws(() => applyRequiredChecks([], true, api, print), /空/);
  assert.equal(calls.length, 0);
  assert.throws(() => applyRequiredChecks(["check"], true, () => [item, item], print), /1件/);
  let reads = 0;
  assert.throws(() => applyRequiredChecks(["cross-review"], true, (method, path, body) => {
    assert.equal(method, "GET");
    if (path === endpoint && ++reads === 2) return { ...ruleset, updated_at: "new" };
    return api(method, path, body);
  }, print), /変わりました/);
});
