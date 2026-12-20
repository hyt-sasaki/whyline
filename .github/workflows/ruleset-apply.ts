import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { array, record, registry, requiredSources } from "./required-checks.ts";

const repo = "hyt-sasaki/whyline";
const apiRoot = `repos/${repo}`;
const required = "required_status_checks";

export type Api = (method: "GET" | "PUT", endpoint: string, body?: unknown) => unknown;

export function applyRequiredChecks(
  names: readonly string[], yes: boolean, api: Api, print: (line: string) => void,
  confirmMain?: () => void,
): void {
  if (names.length === 0) throw new Error(`${registry} が空です。必須チェックをすべて外す操作は扱いません。`);
  const branchRules = () => array(api("GET", `${apiRoot}/rules/branches/main`), "main の規則")
    .map((rule) => record(rule, "main の規則")).filter((rule) => rule.type === required);
  const checked = branchRules();
  const [branch] = checked;
  if (checked.length !== 1 || branch.ruleset_source_type !== "Repository" || branch.ruleset_source !== repo
      || typeof branch.ruleset_id !== "number" || !Number.isSafeInteger(branch.ruleset_id) || branch.ruleset_id <= 0) {
    throw new Error("main に適用されるリポジトリ所有の必須チェック規則を1件に絞れません。");
  }
  const endpoint = `${apiRoot}/rulesets/${branch.ruleset_id}`;
  const current = record(api("GET", endpoint), "ruleset");
  const ref = record(record(current.conditions, "ruleset の対象").ref_name, "ruleset のブランチ");
  if (current.id !== branch.ruleset_id || current.source_type !== "Repository" || current.source !== repo
      || current.target !== "branch" || current.enforcement !== "active"
      || !(isDeepStrictEqual(ref.include, ["refs/heads/main"]) || isDeepStrictEqual(ref.include, ["~DEFAULT_BRANCH"]))
      || !isDeepStrictEqual(ref.exclude, [])) {
    throw new Error("対象が main だけの有効な ruleset ではありません。");
  }
  const rules = array(current.rules, "ruleset の規則").map((rule) => record(rule, "ruleset の規則"));
  const statusRules = rules.filter((rule) => rule.type === required);
  if (statusRules.length !== 1) throw new Error("ruleset 内の必須チェック規則を1件に絞れません。");
  const statusRule = statusRules[0];
  const parameters = record(statusRule.parameters, "必須チェックの設定");
  const contexts = new Map<string, Record<string, unknown>>();
  for (const value of array(parameters.required_status_checks, "必須チェック")) {
    const item = record(value, "必須チェックの項目");
    const name = item.context;
    if (typeof name !== "string" || !name.trim() || contexts.has(name)) throw new Error("必須チェック名が不正か重複しています。");
    contexts.set(name, item);
  }

  const additions = names.filter((name) => !contexts.has(name)).sort();
  const removals = [...contexts.keys()].filter((name) => !names.includes(name)).sort();
  if (additions.length === 0 && removals.length === 0) {
    print("必須チェックに差分はありません。");
    return;
  }
  print(`${repo} の main（ruleset #${branch.ruleset_id}）`);
  for (const name of additions) print(`+ ${name}`);
  for (const name of removals) print(`- ${name}`);
  if (!yes) {
    print("差分を表示しただけです。反映するには管理者が --yes を付けて実行してください。");
    return;
  }

  confirmMain?.();
  if (!isDeepStrictEqual(branchRules(), checked) || !isDeepStrictEqual(api("GET", endpoint), current)) {
    throw new Error("確認中に ruleset が変わりました。差分を確認し直してください。");
  }
  // The API replaces the rules array. Keep every other rule and parameter from the read.
  const updated = { ...statusRule, parameters: {
    ...parameters,
    required_status_checks: [...names].sort().map((name) => contexts.get(name) ?? { context: name }),
  } };
  api("PUT", endpoint, { rules: rules.map((rule) => rule === statusRule ? updated : rule) });
  print("必須チェックを反映しました。");
}

const gh: Api = (method, endpoint, body) => JSON.parse(execFileSync("gh", [
  "api", "--hostname", "github.com", "--method", method, endpoint, ...(method === "PUT" ? ["--input", "-"] : []),
], { encoding: "utf8", input: body === undefined ? undefined : JSON.stringify(body), timeout: 20_000 }));

function confirmMain(): void {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", timeout: 10_000 }).trim();
  const head = record(record(gh("GET", `${apiRoot}/git/ref/heads/main`), "GitHub の main").object, "main のコミット").sha;
  if (git("branch", "--show-current") !== "main" || git("rev-parse", "HEAD") !== head
      || git("status", "--porcelain", "--", registry) !== "") {
    throw new Error("反映には、GitHub と同じコミットの main と、未編集の必須チェック一覧が必要です。");
  }
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    const yes = args.length === 1 && args[0] === "--yes";
    if (args.length && !yes) throw new Error("使い方: mise run ruleset:apply -- [--yes]");
    if (process.env.CI || process.env.GITHUB_ACTIONS) throw new Error("ruleset:apply は管理者の手元でだけ実行してください。");
    applyRequiredChecks([...requiredSources().keys()], yes, gh, console.log, confirmMain);
  } catch (error) {
    console.error(`必須チェックを反映できません: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
