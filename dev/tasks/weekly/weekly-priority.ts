import { inline } from "../../modules/github/markup.ts";
import { day, localDate } from "../../modules/github/dates.ts";
import { readPriorityIssues } from "../../modules/github/issues.ts";
import { references } from "../../modules/issue-pr/public.ts";

type Read = ReturnType<typeof readPriorityIssues>;

const prefix = "優先の理由：";
const idleDays = 14;

function time(value: string) {
  const at = Date.parse(value);
  if (!Number.isFinite(at)) throw new Error();
  return at;
}

function progress(issue: Read["issues"][number], pulls: Read["pulls"], now: number) {
  const reason = issue.comments
    .flatMap(({ body, created_at }) => body?.startsWith(prefix)
      ? [{ at: time(created_at), text: body.slice(prefix.length).split(/\r?\n/)[0] }] : [])
    .sort((a, b) => a.at - b.at).at(-1);
  const work = pulls.filter(pr => references(pr.body, "targets").includes(issue.number));
  const open = work.filter(pr => pr.state === "open").map(pr => "#" + pr.number);
  const since = reason && Math.max(reason.at, ...work.flatMap(pr => pr.merged_at === null ? [] : [time(pr.merged_at)]));
  const days = since === undefined ? 0 : Math.floor((now - since) / day);
  return {
    open: open.length > 0,
    line: `  - #${issue.number} （${inline(issue.title)}） 理由：${reason ? inline(reason.text) : "書かれていません"} 作業の PR：${open.join("、") || "なし"}`,
    idle: since !== undefined && !open.length && days >= idleDays
      ? [`  - #${issue.number} ${localDate(since)} から ${days} 日`] : [],
  };
}

export function weeklyPriority(now: number, read = readPriorityIssues) {
  try {
    const { issues, pulls } = read();
    if (!issues.length) return { summary: [], details: "" };
    const items = issues.sort((a, b) => a.number - b.number).map(issue => progress(issue, pulls, now));
    const idle = items.flatMap(item => item.idle);
    const summary = [[
      `優先の印（priority:high）の付いた Issue は ${items.length} 件です。うち ${items.filter(item => !item.open).length} 件は、作業の PR が開いていません。基準に合わないものは、管理者が印を外してください。`,
      ...items.map(item => item.line),
    ].join("\n")];
    if (idle.length) summary.push([
      `2 週続けて作業が始まっていない Issue は ${idle.length} 件です。印を外すか、理由を書き直してください。`, ...idle,
    ].join("\n"));
    return { summary, details: "" };
  } catch {
    // 途中まで読んだ件数を表示せず、点検時間の記録は残す。
    return {
      summary: ["未集計 優先の印の付いた Issue"],
      details: "## 優先の印の付いた Issue\n\nIssue、コメント、PR のどれかを取得できなかったため未集計です。gh の認証・通信を確認してください。",
    };
  }
}
