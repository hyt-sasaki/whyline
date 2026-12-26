import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { github, repo, type Api } from "../roadmap-github.ts";
import { dashboard } from "./data.ts";
import { html } from "./html.ts";
import { previous, snapshot, type Previous } from "./state.ts";
import type { Project } from "./progress.ts";

export function generate(dir: string, api: Api, now: number, before: Previous, source?: Project) {
  const data = dashboard(api, now, source);
  const page = html(data, before);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), page);
  writeFileSync(join(dir, "state.json"), JSON.stringify(snapshot(data)) + "\n");
}

function checkSource(env: NodeJS.ProcessEnv) {
  const event = env.GITHUB_EVENT_NAME;
  if (event === "pull_request" || event === "pull_request_target" ||
      (event === "workflow_run" && env.PR_REPOSITORY !== repo)) {
    throw new Error("fork や PR のコードでは生成しません。main の相互レビュー判定後に更新します。");
  }
  if (env.GITHUB_ACTIONS !== "true" || env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== "refs/heads/main" ||
      !["push", "issues", "schedule", "workflow_run"].includes(event ?? "")) {
    throw new Error("公開ページの生成は whyline の main の workflow に限ります。");
  }
  if (!env.GH_TOKEN?.trim()) throw new Error("GH_TOKEN がないため、GitHub の公開情報を取得できません。");
}

if (import.meta.main) {
  try {
    checkSource(process.env);
    const now = Date.now();
    generate("_site", github, now, await previous(now));
    console.log("ロードマップと比較用の state.json を生成しました。");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "ロードマップを生成できません。");
    process.exitCode = 1;
  }
}
