import { setTimeout } from "node:timers/promises";
import { requiredSources } from "../../.github/workflows/required-checks.ts";
import { sha, turn } from "../dashboard/turn.ts";
import { readPull, validId, type Issue, type PullDetail } from "../github/responses.ts";
import { github, repo, type Api } from "../github/api.ts";
import { checkMergeSource, readWorkflowEvent, writeWorkflowOutput } from "../github/ci.ts";
import { readDecision, references } from "../issue-pr/body.ts";
import { mergeTarget, validTarget, type Candidate, type Completion, type Target } from "./merge-target.ts";
import { autoRoute } from "./review-route.ts";

// check と同時に review-route.yml も起動する。結果がまだなければ、読み取り側でだけ待つ。
export async function select(api: Api, event: Completion, wait = () => setTimeout(5000)) {
  const target = mergeTarget(api, event);
  if (!target) return "判定した PR と main を特定できません。";
  const attempts = event.workflow_run.path === ".github/workflows/check.yml" ? 12 : 0;
  for (let i = 0; ; i++) {
    const route = autoRoute(api, target);
    if (route === "auto-merge") return target;
    if (route !== "missing" || i >= attempts) return "この PR と main に対する、自動マージの候補という判定がありません。";
    await wait();
  }
}

function samePull(pr: PullDetail, target: Target) {
  // 一番下の PR も base は main。Stacked PR は管理者が一番上からまとめてマージする。
  if (pr.stack !== undefined && pr.stack !== null) return false;
  return pr.number === target.number && pr.state === "open" && pr.head.repo?.full_name === repo &&
    validId(pr.base.repo.id) && pr.head.repo.id === pr.base.repo.id &&
    pr.base.repo.full_name === repo && pr.base.ref === "main" && pr.head.sha === target.head &&
    Array.isArray(pr.labels) && pr.labels.every(label => typeof label.name === "string" && label.name.toLowerCase() !== "gate-override");
}

// 3 行がそろい、決めることが残っていないときだけ、自動でマージしてよい。
function decisions(body: string | null) {
  const { lines, merge, before } = readDecision(body);
  const [, first, rest] = lines;
  if (lines.length !== 3 || merge !== "よい" ||
      !/^決めてほしいこと(?:、後に回したこと)?[ \t]*[：:][ \t]*なし$/.test(rest) ||
      !/^先に入れる[ \t]+PR[ \t]*[：:][ \t]*(?:なし|#[1-9]\d*)/.test(first)) return;
  if (first.includes("#") && !before.length) return;
  return before;
}

class MergeError extends Error {}

// 自動マージでは、本文に Closes があっても GitHub が Issue を閉じない（#692）。
function close(api: Api, number: number) {
  const issue = api("GET", `issues/${number}`) as Issue;
  if (issue.pull_request || issue.state !== "open") return;
  api("PATCH", `issues/${number}`, { state: "closed" });
}

export function merge(api: Api, target: Candidate, required: ReturnType<typeof requiredSources>): string {
  if (!validTarget(target) || typeof target.main !== "string" || !sha.test(target.main) || target.head === target.main || !required.size) {
    return "対象のコミットまたは必須の検査が不明です。";
  }
  const pr = readPull(api, target.number);
  if (!samePull(pr, target)) return "対象の PR が変わったか、手動での判断が必要です。";
  const before = decisions(pr.body);
  if (!before) return "PR 本文の判断欄が未確定です。";

  const next = turn(api, pr, required);
  if (next.kind !== "manager") return next.label;
  for (const number of before) {
    const dependency = readPull(api, number);
    if (dependency.number !== number || !dependency.merged_at) return `先に入れる PR #${number} がマージされていません。`;
  }
  if (autoRoute(api, target) !== "auto-merge") return "review-route が変わりました。";
  const current = readPull(api, target.number);
  const main = api("GET", "git/ref/heads/main") as { object: { sha: string } };
  if (main.object.sha !== target.main || !samePull(current, target) || current.body !== pr.body ||
      current.draft !== false || current.mergeable !== true || current.mergeable_state !== "clean") {
    return "確認中に main または PR の状態が変わりました。";
  }

  // 照合後の push は GitHub に拒否させる。マージの結果を確認できないときは再送しない。
  const result = api("PUT", `pulls/${target.number}/merge`, { sha: target.head }) as { merged: boolean; sha: string };
  if (result?.merged !== true || typeof result.sha !== "string" || !sha.test(result.sha)) {
    throw new MergeError("マージの結果を確認できません。再実行の前に PR を確認してください。");
  }
  const failed: string[] = [];
  const run = (name: string, step: () => void) => {
    try { step(); } catch { failed.push(name); }
  };
  const start = (file: string) =>
    run(`${file} の起動`, () => { api("POST", `actions/workflows/${file}/dispatches`, { ref: "main" }); });
  // ページとロードマップは Issue の開閉を読むので、閉じたあとに起動する。
  start("check.yml");
  for (const number of references(pr.body, "closes")) run(`#${number} を閉じる`, () => close(api, number));
  start("dashboard.yml");
  start("roadmap.yml");
  if (failed.length) throw new MergeError(`マージは済みました。次のことは、終わったか確認できません：${failed.join("、")}。`);
  return `PR #${target.number} をマージし、main の検査と更新を起動しました。`;
}

if (import.meta.main) {
  try {
    const env = process.env;
    checkMergeSource(env, sha);
    const event = readWorkflowEvent<Completion>(env);
    if (process.argv[2] === "select") {
      const result = await select(github, event);
      if (typeof result === "string") console.log(result);
      else writeWorkflowOutput(env, "target", result);
    } else if (process.argv[2] === "merge") {
      const target = mergeTarget(github, event);
      const candidate: Candidate = JSON.parse(env.CANDIDATE!);
      if (!target || target.number !== candidate.number || target.head !== candidate.head) {
        console.log("再確認した対象が区分の判定時と違います。");
      } else console.log(merge(github, candidate, requiredSources()));
    } else throw new Error();
  } catch (error) {
    console.error(error instanceof MergeError ? error.message :
      "自動マージの確認に失敗しました。再実行の前に PR と main の実行履歴を確認してください。");
    process.exitCode = 1;
  }
}
