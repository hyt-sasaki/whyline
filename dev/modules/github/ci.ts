import { appendFileSync, readFileSync } from "node:fs";
import { repo } from "./api.ts";

function mainWorkflow(env: NodeJS.ProcessEnv, events: string[]): boolean {
  return env.GITHUB_ACTIONS === "true" && env.GITHUB_REPOSITORY === repo &&
    env.GITHUB_REF === "refs/heads/main" && events.includes(env.GITHUB_EVENT_NAME ?? "");
}

export function checkMergeSource(env: NodeJS.ProcessEnv, sha: RegExp): void {
  if (!mainWorkflow(env, ["workflow_run"]) || !env.GITHUB_SHA || !sha.test(env.GITHUB_SHA) || !env.GH_TOKEN?.trim()) {
    throw new Error();
  }
}

export function isWorkflowRun(env: NodeJS.ProcessEnv): boolean {
  return env.GITHUB_EVENT_NAME === "workflow_run";
}

export function readWorkflowEvent<T>(env: NodeJS.ProcessEnv): T {
  return JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!, "utf8")) as T;
}

export function writeWorkflowOutput(env: NodeJS.ProcessEnv, name: string, value: unknown): void {
  appendFileSync(env.GITHUB_OUTPUT!, `${name}=${JSON.stringify(value)}\n`);
}

export function checkDashboardSource(env: NodeJS.ProcessEnv): void {
  const event = env.GITHUB_EVENT_NAME;
  if (event === "pull_request" || event === "pull_request_target" ||
      (event === "workflow_run" && env.PR_REPOSITORY !== repo)) {
    throw new Error("fork や PR のコードでは生成しません。main の相互レビュー判定後に更新します。");
  }
  if (!mainWorkflow(env, ["push", "issues", "schedule", "workflow_run", "workflow_dispatch"])) {
    throw new Error("公開ページの生成は whyline の main の workflow に限ります。");
  }
  if (!env.GH_TOKEN?.trim()) throw new Error("GH_TOKEN がないため、GitHub の公開情報を取得できません。");
}

export function checkRoadmapSource(env: NodeJS.ProcessEnv): void {
  if (!mainWorkflow(env, ["push", "schedule", "workflow_dispatch"])) {
    throw new Error("固定 Issue の更新は main の push、定時、workflow_dispatch だけで実行します。");
  }
}

export function adapterEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...env, GH_TOKEN: undefined, GITHUB_TOKEN: undefined, GH_ENTERPRISE_TOKEN: undefined };
}
