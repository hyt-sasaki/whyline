import { github, list, type Api } from "../github/api.ts";
import { readWorkflowEvent } from "../github/ci.ts";

type Pull = {
  number: number;
  head: { ref: string; repo: { id: number } | null };
  base: { sha: string };
};
type Run = {
  head_sha: string; head_branch: string; head_repository: { id: number };
  pull_requests: Pull[];
};

export function reviewTarget(api: Api, run: Run) {
  if (!/^[0-9a-f]{40}$/.test(run.head_sha)) throw new Error("check の対象コミットが分かりません。");
  // fork などで pull_requests が空なら、同じコミットを含む PR を GitHub に尋ねる。
  // 同名のブランチが別の fork にあっても取り違えない。
  const pulls = run.pull_requests.length ? run.pull_requests : [...list<Pull>(api, `commits/${run.head_sha}/pulls`)];
  const [pr, ...others] = pulls.filter(({ head }) =>
    head.repo?.id === run.head_repository.id && head.ref === run.head_branch);
  if (!pr || others.length || !Number.isSafeInteger(pr.number) || pr.number < 1 || !/^[0-9a-f]{40}$/.test(pr.base.sha)) {
    throw new Error("check の対象の PR と比較先を 1 つに絞れません。");
  }
  return { number: pr.number, base: pr.base.sha };
}

if (import.meta.main) {
  const event = readWorkflowEvent<{ workflow_run: Run }>(process.env);
  const { number, base } = reviewTarget(github, event.workflow_run);
  console.log(`number=${number}\nbase=${base}`);
}
