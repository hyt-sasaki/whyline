import { day } from "./dashboard/weeks.ts";
import { readOpenedIssues } from "./github/issues.ts";

const prefix = "Issue にする理由：";
// スキル issue-writing の「Issue にするとき」で使う理由。
const reasons = ["これから作るもの", "管理者の判断が先", "1 回では直しきれない", "時期や結果を待つ", "計画した作業", "記録"];
const days = 7;
// 理由を書くルールが main に入った時刻（#699）。それより前の Issue には行がない。2027-01-08 を過ぎたら消してよい。
const started = Date.parse("2027-01-01T05:33:44Z");
const numbers = (issues: { number: number }[]) => issues.map(({ number }) => "#" + number).join("、");

/** 点検までの 7 日に開いた Issue を、本文の最初の行に書いた理由ごとに数える。 */
export function weeklyIssues(now: number, read = readOpenedIssues) {
  try {
    const issues = read(Math.max(now - days * day, started), now);
    if (!issues.length) return { summary: [], details: "" };
    const groups = Map.groupBy(issues, ({ body }) => {
      const line = (body ?? "").trimStart().split(/\r?\n/)[0];
      return reasons.find(reason => new RegExp(`^${prefix}${reason}(?:。|\\s*$)`).test(line)) ?? "";
    });
    const missing = groups.get("") ?? [];
    const counts = reasons.flatMap(reason => groups.has(reason) ? [`  - ${reason} ${groups.get(reason)?.length} 件（${numbers(groups.get(reason) ?? [])}）`] : []);
    if (missing.length) counts.push(`  - 理由の行がない ${missing.length} 件（${numbers(missing)}）。すぐ直せるものは直して閉じ、残すものは本文の最初の行に「${prefix}」を足してください。`);
    return { summary: [[`この ${days} 日に開いた Issue は ${issues.length} 件です。`, ...counts].join("\n")], details: "" };
  } catch {
    return {
      summary: ["未集計 この週に開いた Issue の理由"],
      details: "## この週に開いた Issue の理由\n\nIssue の一覧を取得できなかったため未集計です。gh の認証・通信を確認してください。",
    };
  }
}
