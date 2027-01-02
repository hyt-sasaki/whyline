import { readFileSync } from "node:fs";
import { changedFiles, mergeBase } from "../../modules/external/git.ts";
import { neededArtifacts } from "../../modules/issue-pr/public.ts";

if (import.meta.main) {
  try {
    const [body, ...extra] = process.argv.slice(2);
    if (!body || extra.length) throw new Error("使い方: mise run artifacts:needed -- <PR 本文のファイル>");
    const paths = [...changedFiles({}, mergeBase("origin/main", "HEAD"), "HEAD").keys()];
    for (const name of neededArtifacts(paths, readFileSync(body, "utf8"))) console.log(name);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
