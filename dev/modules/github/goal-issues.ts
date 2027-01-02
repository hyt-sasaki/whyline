import { github, list, type Api } from "./api.ts";
import { validId, type Issue, type Milestone } from "./responses.ts";

function valid(item: Pick<Issue, "number" | "title">) {
  return validId(item.number) && typeof item.title === "string" && item.title.trim().length > 0;
}

export function openGoalIssues(goals: string[], api: Api = github) {
  if (!goals.length) return [];
  const milestones = [...list<Pick<Milestone, "number" | "title">>(api, "milestones?state=all")];
  if (!milestones.every(valid)) throw new Error("マイルストーンの番号と題を読み取れません。");

  return goals.map(goal => {
    const matches = milestones.filter(m => m.title.match(/\bGOAL-\w+/g)?.includes(goal));
    if (matches.length !== 1) {
      throw new Error(`${goal} を題に含むマイルストーンは ${matches.length} 件です。1 件だけになるように題を確認してください。`);
    }
    const path = `issues?milestone=${matches[0].number}&state=open`;
    const issues = [...list<Pick<Issue, "number" | "title" | "state" | "body" | "pull_request">>(api, path)].filter(i => !i.pull_request && i.state !== "closed");
    if (issues.some(i => !valid(i) || i.state !== "open" || (i.body !== null && typeof i.body !== "string"))) {
      throw new Error(`${goal} の開いた Issue の番号、題、本文を読み取れません。`);
    }
    return { goal, issues };
  });
}
