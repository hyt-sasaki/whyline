import { readFileSync } from "node:fs";
import { openGoalIssues } from "../../modules/github/goal-issues.ts";
import { inline } from "../../modules/github/markup.ts";

/** 「対象の REQ」という欄の名前。決めるのは Issue の型だけにして、ここでは読む。 */
function readLabel() {
  const form = readFileSync(new URL("../../../.github/ISSUE_TEMPLATE/planning.yml", import.meta.url), "utf8");
  const label = /^ +id: target-req\n +attributes:\n +label: (.+)$/m.exec(form)?.[1];
  if (!label) throw new Error("Issue の型 planning.yml から、対象の REQ の欄の名前を読めません");
  return RegExp.escape(label);
}

// 「対象の REQ：」の行か、Issue の型が作る見出し「### 対象の REQ」の節から読む。
// 点検の Issue のひな形（milestone-review.md）は、番号を並べずに「GOAL-… に属するすべて」と書く。本文のほかの所に出る番号は、対象とは限らない。
function targets(body: string | null, label: string) {
  const text = (body ?? "").replaceAll("\r\n", "\n").replace(/<!--[^]*?-->/g, "");
  const found = new RegExp(`^#{1,6} +${label}.*\\n([^]*?)(?=^#{1,6} |(?![^]))|^(?:[-*] +)?\\**${label}.*`, "m").exec(text);
  return (found?.[1] ?? found?.[0] ?? "").match(/\b(?:(?:REQ|SPEC)-[0-9a-z]{4}\b|GOAL-[0-9a-z]{4}(?=）? *に属するすべて))/g) ?? [];
}

/**
 * GOAL のマイルストーンにある開いた Issue のうち、対象の REQ にその GOAL の要件も仕様も、GOAL のすべてだとも書いていないものを挙げる。
 * file は、点検した commit で動かした `whyline query requirements` の出力。
 */
export function weeklyMilestones(file: string, readIssues = openGoalIssues) {
  const label = readLabel();
  try {
    const goals = new Map(readFileSync(file, "utf8").trimEnd().split("\n").map(line => {
      const { id, goal } = JSON.parse(line) as { id: string; goal: string };
      return [id, goal];
    }));
    const rows = readIssues([...new Set(goals.values())]).flatMap(({ goal, issues }) =>
      issues.filter(({ body }) => !targets(body, label).some(id => id === goal || goals.get(id) === goal))
        .map(({ number, title }) => `  - #${number} （${inline(title)}） ${goal}`));
    if (!rows.length) return { summary: [], details: "" };
    return { summary: [[
      `マイルストーンにある Issue のうち、GOAL の要件につながらないものは ${rows.length} 件です。` +
        "要件を満たすのに要るなら本文の「対象の REQ」に番号を書き、要らなければマイルストーンから外してください。",
      ...rows,
    ].join("\n")], details: "" };
  } catch {
    return {
      summary: ["未集計 GOAL の要件につながらない Issue"],
      details: "## GOAL の要件につながらない Issue\n\nIssue か、点検した commit の `whyline query requirements` の出力を読めなかったため未集計です。" +
        "gh の認証・通信と、GOAL ごとにマイルストーンが 1 つあることを確認してください。",
    };
  }
}
