import { readCue } from "../../modules/external/cue.ts";
import { gitOutput } from "../../modules/external/git.ts";
import { openGoalIssues } from "../../modules/github/goal-issues.ts";
import { inline } from "../../modules/github/markup.ts";

/** 点検した commit の定義ファイルから、要件と仕様の ID ごとに GOAL を読む。 */
function readGoals(commit: string) {
  const options = { stdio: "pipe", timeout: 15_000 } as const;
  const input = gitOutput(["show", `${commit}:ledger/specs.cue`], options);
  return readCue(["cue:", "-", "-e", "{for id, n in nodes if n.goal != _|_ {(id): n.goal}}"], { ...options, input }) as Record<string, string>;
}

// 「対象の REQ：」の行か、Issue の型が作る見出し「### 対象の REQ」の節から読む。本文のほかの所に出る番号は、対象とは限らない。
function targets(body: string | null) {
  const text = (body ?? "").replaceAll("\r\n", "\n").replace(/<!--[^]*?-->/g, "");
  const found = /^#{1,6} +対象の REQ.*\n([^]*?)(?=^#{1,6} |(?![^]))|^(?:[-*] +)?\**対象の REQ.*/m.exec(text);
  return (found?.[1] ?? found?.[0] ?? "").match(/\b(?:REQ|SPEC)-[0-9a-z]{4}\b/g) ?? [];
}

/** GOAL のマイルストーンにある開いた Issue のうち、対象の REQ にその GOAL の要件も仕様も書いていないものを挙げる。 */
export function weeklyMilestones(commit: string, readIssues = openGoalIssues, read = readGoals) {
  try {
    const goals = read(commit);
    const rows = readIssues([...new Set(Object.values(goals))]).flatMap(({ goal, issues }) =>
      issues.filter(({ body }) => !targets(body).some(id => goals[id] === goal))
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
      details: "## GOAL の要件につながらない Issue\n\nIssue か、点検した commit の `ledger/specs.cue` を読めなかったため未集計です。" +
        "gh の認証・通信と、GOAL ごとにマイルストーンが 1 つあることを確認してください。",
    };
  }
}
