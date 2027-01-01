import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Api } from "./github/api.ts";
import { readOpenedIssues } from "./github/issues.ts";
import { weeklyIssues } from "./weekly-issues.ts";

const now = Date.parse("2027-01-11T03:00:00Z");
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
const issue = (number: number, body: string | null, more = {}) => ({ number, body, created_at: ago(1), ...more });

function report(issues: unknown[]) {
  const api: Api = (method, path) => {
    assert.equal(method, "GET");
    assert.match(path, /^issues\?state=all&since=2027-01-04T03:00:00\.000Z&/);
    return issues;
  };
  return weeklyIssues(now, (from, to) => readOpenedIssues(from, to, api));
}

test("この 7 日に開いた Issue を理由ごとに数え、最初の行に決まった理由がないものを番号で挙げる", () => {
  const { summary, details } = report([
    issue(1, "Issue にする理由：計画した作業"), issue(2, "Issue にする理由：計画した作業。中身\r\n2 行目"), issue(3, "\nIssue にする理由：時期や結果を待つ。2027-02-01"),
    issue(4, "説明\nIssue にする理由：記録"), issue(5, null), issue(6, "Issue にする理由：大事だから"), issue(7, "Issue にする理由：記録的な量の直し"),
    issue(8, null, { pull_request: {} }), issue(9, null, { created_at: ago(7.01) }), issue(10, "Issue にする理由：記録", { created_at: ago(7) }),
    issue(11, null, { created_at: ago(-0.01) }),
  ]);
  assert.deepEqual(summary, [[
    "この 7 日に開いた Issue は 8 件です。",
    "  - 時期や結果を待つ 1 件（#3）", "  - 計画した作業 2 件（#1、#2）", "  - 記録 1 件（#10）",
    "  - 理由の行がない 4 件（#4、#5、#6、#7）。すぐ直せるものは直して閉じ、残すものは本文の最初の行に「Issue にする理由：」を足してください。",
  ].join("\n")]);
  assert.equal(details, "");
});

test("理由を書くルールより前に開いた Issue は読まない", () => {
  let from = 0;
  weeklyIssues(Date.parse("2027-01-04T03:00:00Z"), (start) => { from = start; return []; });
  assert.equal(from, Date.parse("2027-01-01T05:33:44Z"));
});

test("スキルに書いた理由は、すべて理由として数える", () => {
  const skill = readFileSync(new URL("../.apm/skills/issue-writing/SKILL.md", import.meta.url), "utf8");
  const table = skill.split("| Issue にする理由 |")[1].split("\n\n")[0].split("\n").slice(2).map(row => row.split("|")[1].trim());
  const others = skill.split("### Issue にするとき")[1].split("例：")[0].match(/(?<=は `)[^`]+(?=`)/g) ?? [];
  const example = /^例：(Issue にする理由：.+)$/m.exec(skill)?.[1];
  const reasons = [...table, ...others];
  assert.equal(reasons.length, 6);
  const { summary } = report([...reasons.map((reason, i) => issue(i + 1, `Issue にする理由：${reason}`)), issue(7, example ?? "")]);
  for (const reason of reasons) assert.match(summary[0], new RegExp(`- ${reason} \\d 件`));
  assert.doesNotMatch(summary[0], /理由の行がない/);
});

test("開いた Issue がなければ何も出さず、読めなければ未集計とする", () => {
  assert.deepEqual(report([]), { summary: [], details: "" });
  const { summary, details } = weeklyIssues(now, () => { throw new Error("offline"); });
  assert.deepEqual(summary, ["未集計 この週に開いた Issue の理由"]);
  assert.match(details, /未集計です/);
});
