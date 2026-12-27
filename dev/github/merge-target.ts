import { sha } from "../dashboard/turn.ts";
import { validId } from "../roadmap/roadmap.ts";
import { list, repo, type Api } from "./api.ts";

type Repository = { id: number; full_name: string };
type Pull = {
  number: number;
  head: { repo: { id: number } | null; ref: string; sha: string };
  base: { repo: { id: number }; ref: string; sha: string };
};
export type Completion = {
  action: string;
  repository: Repository;
  workflow_run: {
    id: number; path: string; event: string; conclusion: string;
    head_sha: string; head_branch: string; head_repository: Repository; pull_requests: Pull[];
  };
};
export type Target = { number: number; head: string; base: string };

export function validTarget(t: Target): boolean {
  return validId(t.number) && typeof t.head === "string" && sha.test(t.head) &&
    typeof t.base === "string" && sha.test(t.base) && t.head !== t.base;
}

// pull_requests に記録された比較元を使う。今の PR から古い判定の比較元は復元できない。
export function runTarget({ repository, workflow_run: run }: Completion): Target | undefined {
  const [pr, ...others] = run.pull_requests;
  if (!pr || others.length || !validId(repository.id) || pr.head.repo?.id !== repository.id || pr.base.repo?.id !== repository.id ||
      pr.head.ref !== run.head_branch || pr.head.sha !== run.head_sha || pr.base.ref !== "main") return;
  const target = { number: pr.number, head: pr.head.sha, base: pr.base.sha };
  if (validTarget(target)) return target;
}

type Status = { context: string; state: string; target_url: string | null; description: string; creator: { login: string } };

// 新しい順。失敗や出所の違う結果を飛ばして古い成功を拾わない。
export function latest(api: Api, head: string, context: string) {
  for (const status of list<Status>(api, `commits/${head}/statuses`)) {
    if (typeof status.context !== "string") throw new Error("ステータスの名前が不明です。");
    if (status.context.toLowerCase() === context) return status;
  }
}

export function mergeTarget(api: Api, event: Completion, main: string): Target | undefined {
  const { repository, workflow_run: run } = event;
  if (event.action !== "completed" || repository.full_name !== repo || !validId(repository.id) ||
      run.head_repository.full_name !== repo || run.head_repository.id !== repository.id ||
      !validId(run.id) || run.conclusion !== "success" || !sha.test(main) || !run.head_branch) return;
  const check = run.path === ".github/workflows/check.yml";
  const review = run.path === ".github/workflows/cross-review.yml";
  if (((check || review) && run.event === "pull_request") || (review && run.event === "pull_request_review")) {
    const target = runTarget(event);
    if (target?.base === main) return target;
    return;
  }

  // issue_comment では head_sha が main で、pull_requests が空のこともある。
  // cross-review.yml がこの実行の URL を書いた head からだけ PR を特定する。
  if (!review || run.event !== "issue_comment" || run.head_branch !== "main" || run.head_sha !== main) return;
  if (run.pull_requests.length > 1) return;
  const [linked] = run.pull_requests;
  const matches: Target[] = [];
  for (const pr of list<Pull>(api, "pulls?state=open&base=main")) {
    const target = { number: pr.number, head: pr.head.sha, base: pr.base.sha };
    if (pr.head.repo?.id !== repository.id || pr.base.repo.id !== repository.id ||
        pr.base.ref !== "main" || target.base !== main || !validTarget(target)) continue;
    const status = latest(api, target.head, "cross-review");
    if (status?.state === "success" && status.creator.login === "github-actions[bot]" &&
        status.target_url === `https://github.com/${repo}/actions/runs/${run.id}`) matches.push(target);
  }
  if (matches.length !== 1) return;
  const [match] = matches;
  if (linked && (linked.number !== match.number || linked.head.repo?.id !== repository.id ||
      linked.head.sha !== match.head || linked.base.ref !== "main" || linked.base.sha !== main)) return;
  return match;
}
