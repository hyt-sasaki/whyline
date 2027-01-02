import { sha, validId, type PullDetail, type Repository } from "../../modules/github/responses.ts";
import { webUrl } from "../../modules/github/web.ts";
import { list, repo, type Api } from "../../modules/github/api.ts";

// workflow_run に付く PR は、GitHubPull より項目が少ない。
export type WorkflowPull = {
  number: number;
  head: { repo: { id: number } | null; ref: string; sha: string };
  base: { repo: { id: number }; ref: string; sha: string };
};
export type Completion = {
  action: string;
  repository: Repository;
  workflow_run: {
    id: number; path: string; event: string; conclusion: string;
    head_sha: string; head_branch: string; head_repository: Repository; pull_requests: WorkflowPull[];
  };
};
export type Target = { number: number; head: string };
export type Candidate = Target & { main: string };

export function validTarget(t: Target): boolean {
  return validId(t.number) && typeof t.head === "string" && sha.test(t.head);
}

/** 検査やレビューの結果とは関係なく、自動ではマージしない PR。Stacked PR、行き先が main でない PR、フォークの PR、gate-override の付いた PR。 */
export function alwaysManual({ stack, head, base, labels }: PullDetail): boolean {
  // 一番下の PR も base は main。Stacked PR は管理者が一番上からまとめてマージする。
  if (stack !== undefined && stack !== null) return true;
  return base.ref !== "main" || base.repo.full_name !== repo || head.repo?.full_name !== repo ||
    !validId(base.repo.id) || head.repo.id !== base.repo.id ||
    !Array.isArray(labels) || labels.some(({ name }) => typeof name !== "string" || name.toLowerCase() === "gate-override");
}

// base.sha は PR が更新された時点の値。行き先だけを確かめ、比較元は再判定時の main から取る。
export function runTarget({ repository, workflow_run: run }: Completion): Target | undefined {
  const [pr, ...others] = run.pull_requests;
  if (!pr || others.length || !validId(repository.id) || pr.head.repo?.id !== repository.id || pr.base.repo?.id !== repository.id ||
      pr.head.ref !== run.head_branch || pr.head.sha !== run.head_sha || pr.base.ref !== "main") return;
  const target = { number: pr.number, head: pr.head.sha };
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

export function mergeTarget(api: Api, event: Completion): Target | undefined {
  const { repository, workflow_run: run } = event;
  if (event.action !== "completed" || repository.full_name !== repo || !validId(repository.id) ||
      run.head_repository.full_name !== repo || run.head_repository.id !== repository.id ||
      !validId(run.id) || run.conclusion !== "success" || !sha.test(run.head_sha) || !run.head_branch) return;
  const check = run.path === ".github/workflows/check.yml";
  const review = run.path === ".github/workflows/cross-review.yml";
  if (((check || review) && run.event === "pull_request") || (review && run.event === "pull_request_review")) {
    return runTarget(event);
  }

  // issue_comment では head_sha が main で、pull_requests が空のこともある。
  // cross-review.yml がこの実行の URL を書いた head からだけ PR を特定する。
  if (!review || run.event !== "issue_comment" || run.head_branch !== "main") return;
  if (run.pull_requests.length > 1) return;
  const [linked] = run.pull_requests;
  const matches: Target[] = [];
  for (const pr of list<WorkflowPull>(api, "pulls?state=open&base=main")) {
    const target = { number: pr.number, head: pr.head.sha };
    if (pr.head.repo?.id !== repository.id || pr.base.repo.id !== repository.id ||
        pr.base.ref !== "main" || !validTarget(target)) continue;
    const status = latest(api, target.head, "cross-review");
    if (status?.state === "success" && status.creator.login === "github-actions[bot]" &&
        status.target_url === `${webUrl}/actions/runs/${run.id}`) matches.push(target);
  }
  if (matches.length !== 1) return;
  const [match] = matches;
  if (linked && (linked.number !== match.number || linked.head.repo?.id !== repository.id ||
      linked.head.sha !== match.head || linked.base.ref !== "main" || linked.base.repo?.id !== repository.id)) return;
  return match;
}
