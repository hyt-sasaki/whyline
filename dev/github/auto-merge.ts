import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { requiredSources } from "../../.github/workflows/required-checks.ts";
import { references } from "../dashboard/data.ts";
import { sha, turn } from "../dashboard/turn.ts";
import { validId, type GitHubPull } from "../roadmap/roadmap.ts";
import { github, repo, type Api } from "./api.ts";
import { mergeTarget, validTarget, type Candidate, type Completion, type Target } from "./merge-target.ts";
import { autoRoute } from "./review-route.ts";

type Repository = { id: number; full_name: string };
type Pull = GitHubPull & {
  head: { repo: Repository | null };
  base: { repo: Repository };
  labels: { name: string }[];
  mergeable: boolean | null; mergeable_state: string;
};

// check と同時に review-route.yml も起動する。結果がまだなければ、読み取り側でだけ待つ。
export async function select(api: Api, event: Completion, wait = () => setTimeout(5000)) {
  const target = mergeTarget(api, event);
  if (!target) return "判定した PR と main を特定できません。";
  const attempts = event.workflow_run.path === ".github/workflows/check.yml" ? 12 : 0;
  for (let i = 0; ; i++) {
    const route = autoRoute(api, target);
    if (route === "auto-merge") return target;
    if (route !== "missing" || i >= attempts) return "この PR と main に対する「読まずにマージ」の判定がありません。";
    await wait();
  }
}

function samePull(pr: Pull, target: Target) {
  return pr.number === target.number && pr.state === "open" && pr.head.repo?.full_name === repo &&
    validId(pr.base.repo.id) && pr.head.repo.id === pr.base.repo.id &&
    pr.base.repo.full_name === repo && pr.base.ref === "main" && pr.head.sha === target.head &&
    Array.isArray(pr.labels) && pr.labels.every(label => typeof label.name === "string" && label.name.toLowerCase() !== "gate-override");
}

function decisions(body: string | null) {
  if (typeof body !== "string") return;
  const sections = body.replace(/<!--[^]*?-->/g, "").split(/^##[ \t]+/m).slice(1)
    .filter(section => /^判断してほしいこと[ \t]*\r?\n/.test(section));
  if (sections.length !== 1) return;
  const fields = sections[0].trim().split(/\r?\n/).slice(1).filter(line => line.trim());
  const [merge, before, decision] = fields.map(line => line.replace(/^ {0,3}[-*+][ \t]+/, "").trimEnd());
  if (fields.length !== 3 || !/^マージしてよいか[ \t]*[：:][ \t]*よい/.test(merge) ||
      !/^決めてほしいこと(?:、後に回したこと)?[ \t]*[：:][ \t]*なし$/.test(decision) ||
      !/^先に入れる[ \t]+PR[ \t]*[：:][ \t]*(?:なし|#[1-9]\d*)/.test(before)) return;
  const ids = references(body, "before");
  if (before.includes("#") && !ids.length) return;
  return ids;
}

class MergeError extends Error {}

export function merge(api: Api, target: Candidate, required: ReturnType<typeof requiredSources>): string {
  if (!validTarget(target) || typeof target.main !== "string" || !sha.test(target.main) || target.head === target.main || !required.size) {
    return "対象のコミットまたは必須の検査が不明です。";
  }
  const path = `pulls/${target.number}`;
  const pr = api("GET", path) as Pull;
  if (!samePull(pr, target)) return "対象の PR が変わったか、手動での判断が必要です。";
  const before = decisions(pr.body);
  if (!before) return "PR 本文の判断欄が未確定です。";

  const next = turn(api, pr, required);
  if (next.kind !== "manager") return next.label;
  for (const number of before) {
    const dependency = api("GET", `pulls/${number}`) as Pull;
    if (dependency.number !== number || dependency.state !== "closed") return `先に入れる PR #${number} が閉じていません。`;
  }
  if (autoRoute(api, target) !== "auto-merge") return "review-route が変わりました。";
  const current = api("GET", path) as Pull;
  const main = api("GET", "git/ref/heads/main") as { object: { sha: string } };
  if (main.object.sha !== target.main || !samePull(current, target) || current.body !== pr.body ||
      current.draft !== false || current.mergeable !== true || current.mergeable_state !== "clean") {
    return "確認中に main または PR の状態が変わりました。";
  }

  // 照合後の push は GitHub に拒否させる。マージの結果を確認できないときは再送しない。
  const result = api("PUT", path + "/merge", { sha: target.head }) as { merged: boolean; sha: string };
  if (result?.merged !== true || typeof result.sha !== "string" || !sha.test(result.sha)) {
    throw new MergeError("マージの結果を確認できません。再実行の前に PR を確認してください。");
  }
  const failed: string[] = [];
  for (const file of ["check.yml", "dashboard.yml", "roadmap.yml"]) {
    try {
      api("POST", `actions/workflows/${file}/dispatches`, { ref: "main" });
    } catch {
      failed.push(file);
    }
  }
  if (failed.length) throw new MergeError(`マージ後の起動を確認できません（${failed.join("、")}）。`);
  return `PR #${target.number} をマージし、main の検査と更新を起動しました。`;
}

if (import.meta.main) {
  try {
    const env = process.env;
    if (env.GITHUB_ACTIONS !== "true" || env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== "refs/heads/main" ||
        env.GITHUB_EVENT_NAME !== "workflow_run" || !env.GITHUB_SHA || !sha.test(env.GITHUB_SHA) || !env.GH_TOKEN?.trim()) {
      throw new Error();
    }
    const event: Completion = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!, "utf8"));
    if (process.argv[2] === "select") {
      const result = await select(github, event);
      if (typeof result === "string") console.log(result);
      else appendFileSync(env.GITHUB_OUTPUT!, `target=${JSON.stringify(result)}\n`);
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
