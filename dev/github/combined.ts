import { requiredSources } from "../../.github/workflows/required-checks.ts";
import { references } from "../dashboard/data.ts";
import { sha, turn } from "../dashboard/turn.ts";
import { validId, type GitHubPull } from "../roadmap/roadmap.ts";
import { github, list, repo, type Api } from "./api.ts";

type Pull = GitHubPull & { head: { repo: { full_name: string } | null } };

function mainHead(api: Api) {
  const ref = api("GET", "git/ref/heads/main") as { ref: string; object: { type: string; sha: string } };
  if (ref.ref !== "refs/heads/main" || ref.object?.type !== "commit" ||
      typeof ref.object.sha !== "string" || !sha.test(ref.object.sha)) {
    throw new Error("main のコミットを確認できません。");
  }
  return ref.object.sha;
}

// ページの「マージ」と同じ判定を使う。fork は head の検査やレビューを読む前に除く。
export function snapshot(api: Api = github) {
  const main = mainHead(api);
  const required = requiredSources();
  const all = [...list<Pull>(api, "pulls?state=all&sort=created&direction=asc")];
  if (all.some(p => !validId(p.number)) || new Set(all.map(p => p.number)).size !== all.length) {
    throw new Error("PR の番号が不正か重複しています。再取得してください。");
  }
  const merged = new Set(all.filter(p => p.merged_at && p.base.ref === "main").map(p => p.number));
  const pulls = [];
  const skipped = [];
  for (const pr of all) {
    if (pr.state !== "open") continue;
    const number = pr.number;
    if (pr.head?.repo?.full_name !== repo) {
      skipped.push({ number, reason: "fork または取得元が不明" });
      continue;
    }
    const state = turn(api, pr, required);
    if (state.kind === "unknown") throw new Error(`#${number} の判定ができません。\n${state.label}`);
    if (state.kind !== "manager") {
      skipped.push({ number, reason: state.label });
      continue;
    }
    const before = references(pr.body, "before").filter(n => !merged.has(n));
    pulls.push({ number, head: pr.head.sha, before });
  }
  if (main !== mainHead(api)) throw new Error("取得中に main が変わりました。もう一度実行してください。");
  return { main, pulls, skipped };
}
