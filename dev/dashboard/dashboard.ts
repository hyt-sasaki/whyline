import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { github, type Api } from "../github/api.ts";
import { checkDashboardSource } from "../github/ci.ts";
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

if (import.meta.main) {
  try {
    checkDashboardSource(process.env);
    const now = Date.now();
    generate("_site", github, now, await previous(now));
    console.log("ロードマップと比較用の state.json を生成しました。");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "ロードマップを生成できません。");
    process.exitCode = 1;
  }
}
