import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { repo, type Api } from "../../modules/github/api.ts";
import { readPriorityIssues } from "../../modules/github/issues.ts";
import { weeklyPriority } from "./weekly-priority.ts";

const [owner] = repo.split("/");
const now = Date.parse("2027-01-17T03:00:00Z");
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
const issue = (number: number, title = "題名") => ({ number, title });
const reason = (days: number, text = "1（守りが働かない）。", login = owner) =>
  ({ user: { login }, body: `優先の理由：${text}\n2 行目は使わない`, created_at: ago(days) });
const pull = (number: number, target: number, merged_at: string | null = null, state = merged_at ? "closed" : "open") =>
  ({ number, state, merged_at, body: `## 対象の Issue\n\nRefs #${target}` });

function report(issues: unknown[], comments: Record<number, unknown[]> = {}, pulls: unknown[] = []) {
  const api: Api = (method, path) => {
    assert.equal(method, "GET");
    if (path.startsWith("issues?labels=priority:high&state=open&")) return issues;
    if (path.startsWith("pulls?state=all&")) return pulls;
    const number = /^issues\/(\d+)\/comments\?/.exec(path)?.[1];
    if (number) return comments[Number(number)] ?? [];
    throw new Error(path);
  };
  return weeklyPriority(now, () => readPriorityIssues(api));
}
const idle = (...args: Parameters<typeof report>) => report(...args).summary[1];

test("印の付いた Issue を番号順に、理由と作業の PR を添えて出し、2 週続けて始まっていないものを別に挙げる", () => {
  const { summary, details } = report(
    [issue(534), issue(299, "`sudo` と <b>"), { ...issue(700), pull_request: {} }, issue(411)],
    { 299: [reason(17)], 534: [reason(30, "2（ほかの作業が進まない）。#1 と #2")] },
    [{ ...pull(701, 534), draft: true }, pull(702, 534)]);
  assert.deepEqual(summary, [
    "優先の印（priority:high）の付いた Issue は 3 件です。うち 2 件は、作業の PR が開いていません。基準に合わないものは、管理者が印を外してください。\n" +
    "  - #299 （<code>sudo</code> と &lt;b&gt;） 理由：1（守りが働かない）。 作業の PR：なし\n" +
    "  - #411 （題名） 理由：書かれていません 作業の PR：なし\n" +
    "  - #534 （題名） 理由：2（ほかの作業が進まない）。#1 と #2 作業の PR：#701、#702",
    "2 週続けて作業が始まっていない Issue は 1 件です。印を外すか、理由を書き直してください。\n  - #299 2026-12-31 から 17 日",
  ]);
  assert.equal(details, "");
});

test("理由から 14 日たち、開いている作業の PR がないときだけ、作業が始まっていないとする", () => {
  assert.match(idle([issue(1)], { 1: [reason(14)] }), /#1 .* から 14 日$/);
  assert.equal(idle([issue(1)], { 1: [reason(13.99)] }), undefined);
  assert.equal(idle([issue(1)], { 1: [reason(40)] }, [pull(2, 1), pull(3, 1, ago(20))]), undefined);
  assert.match(idle([issue(1)], { 1: [reason(40)] }, [pull(2, 9), pull(3, 1, null, "closed")]), /から 40 日/);
});

test("作業の PR がマージされた日か、書き直した理由の日の遅いほうから数え直す", () => {
  assert.equal(idle([issue(1)], { 1: [reason(40)] }, [pull(2, 1, ago(30)), pull(3, 1, ago(13))]), undefined);
  assert.match(idle([issue(1)], { 1: [reason(40)] }, [pull(2, 1, ago(15)), pull(3, 1, ago(30))]), /から 15 日/);
  assert.match(idle([issue(1)], { 1: [reason(15)] }, [pull(2, 1, ago(30))]), /から 15 日/);
  const rewritten = report([issue(1)], { 1: [reason(40, "古い理由"), reason(5, "新しい理由")] });
  assert.equal(rewritten.summary.length, 1);
  assert.match(rewritten.summary[0], /理由：新しい理由 /);
});

test("所有者以外の理由と、コメントの途中に書かれた理由は使わず、理由がなければ日数を数えない", () => {
  const { summary } = report([issue(1)], { 1: [
    reason(40, "他人の理由", "another"), { ...reason(40), user: null },
    { ...reason(40), body: "次のように書く。\n優先の理由：例" }, { ...reason(40), body: null },
  ] }, [pull(2, 1, ago(30))]);
  assert.equal(summary.length, 1);
  assert.match(summary[0], /理由：書かれていません /);
});

test("スキルの記入例をコメントに貼れば理由として読み、数え始める日数もスキルの週数に合う", () => {
  const skill = readFileSync(new URL("../../../.apm/skills/issue-writing/SKILL.md", import.meta.url), "utf8");
  assert.match(skill, /^## 優先の印（priority:high）を付ける基準$/m);
  const body = skill.split("\n").filter(line => line.startsWith("優先の理由："));
  assert.equal(body.length, 1);
  const weeks = Number(/(\d+)週続けて作業が始まらなければ/.exec(skill)?.[1]);
  const written = (days: number) => report([issue(1)], { 1: [{ ...reason(days), body: body[0] }] }).summary;
  assert.match(written(0)[0], /理由：1（守りが働かない）。.+ 作業の PR：なし/);
  assert.equal(written(weeks * 7).length, 2);
  assert.equal(written(weeks * 7 - 1).length, 1);
  assert.match(written(weeks * 7)[1], new RegExp(`^${weeks} 週続けて`));
});

test("印の付いた Issue がなければ何も出さず、読み取れなければ途中の件数を出さずに未集計とする", () => {
  assert.deepEqual(report([]), { summary: [], details: "" });
  for (const broken of [
    () => weeklyPriority(now, () => { throw new Error("offline"); }),
    () => report([issue(1)], { 1: [{ ...reason(1), created_at: "" }] }),
  ]) {
    const { summary, details } = broken();
    assert.deepEqual(summary, ["未集計 優先の印の付いた Issue"]);
    assert.match(details, /未集計です/);
  }
});
