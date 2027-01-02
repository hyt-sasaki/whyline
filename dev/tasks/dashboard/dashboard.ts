import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { github, type Api } from "../../modules/github/api.ts";
import { checkDashboardSource } from "../../modules/github/ci.ts";
import { dashboard } from "./data.ts";
import { html } from "./html.ts";
import type { Project } from "./progress.ts";

export function generate(dir: string, api: Api, now: number, source?: Project) {
  const page = html(dashboard(api, now, source));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), page);
}

if (import.meta.main) {
  try {
    checkDashboardSource(process.env);
    generate("_site", github, Date.now());
    console.log("ロードマップを生成しました。");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "ロードマップを生成できません。");
    process.exitCode = 1;
  }
}
