import { readFileSync } from "node:fs";
import { day } from "../../modules/github/dates.ts";
import { readOpenedIssues } from "../../modules/github/issues.ts";

const prefix = "Issue にする理由：";
const skill = new URL("../../../.apm/skills/issue-writing/SKILL.md", import.meta.url);
const days = 7;
// 理由を書くルールが main に入った時刻（#699）。それより前の Issue には行がない。2027-01-08 を過ぎたら消してよい。
const started = Date.parse("2027-01-01T05:33:44Z");
const numbers = (issues: { number: number }[]) => issues.map(({ number }) => "#" + number).join("、");

/** Issue にする理由。書くのはスキルだけにして、ここでは読む。 */
function readReasons(): string[] {
  const text = readFileSync(skill, "utf8");
  const table = /^\| Issue にする理由 \|.*\n.*\n((?:\|.*\n)+)/m.exec(text)?.[1].trimEnd().split("\n").map(row => row.split("|")[1].trim()) ?? [];
  const others = /^### Issue にするとき$([^]*?)^例：/m.exec(text)?.[1].match(/(?<=は `)[^`]+(?=`)/g) ?? [];
  if (!table.length || !others.length) throw new Error("issue-writing スキルから、Issue にする理由を読めません");
  return [...table, ...others];
}

/** 点検までの 7 日に開いた Issue を、本文の最初の行に書いた理由ごとに数える。 */
export function weeklyIssues(now: number, read = readOpenedIssues) {
  const reasons = readReasons();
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
