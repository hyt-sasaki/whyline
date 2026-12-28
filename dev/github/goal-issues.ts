import { github, list, type Api } from "./api.ts";

type Item = { number: number; title: string };
type Issue = Item & { state: string; body: string | null; pull_request?: unknown };

function valid(item: Item) {
  return Number.isSafeInteger(item.number) && item.number > 0 && typeof item.title === "string" && item.title.trim().length > 0;
}

export function openGoalIssues(goals: string[], api: Api = github) {
  if (!goals.length) return [];
  const milestones = [...list<Item>(api, "milestones?state=all")];
  if (!milestones.every(valid)) throw new Error("マイルストーンの番号と題を読み取れません。");

  return goals.map(goal => {
    const matches = milestones.filter(m => m.title.match(/\bGOAL-\w+/g)?.includes(goal));
    if (matches.length !== 1) {
      throw new Error(`${goal} を題に含むマイルストーンは ${matches.length} 件です。1 件だけになるように題を確認してください。`);
    }
    const path = `issues?milestone=${matches[0].number}&state=open`;
    const issues = [...list<Issue>(api, path)].filter(i => !i.pull_request && i.state !== "closed");
    if (issues.some(i => !valid(i) || i.state !== "open" || (i.body !== null && typeof i.body !== "string"))) {
      throw new Error(`${goal} の開いた Issue の番号、題、本文を読み取れません。`);
    }
    return { goal, issues };
  });
}
