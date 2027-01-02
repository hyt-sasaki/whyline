import assert from "node:assert/strict";
import { mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openGoalIssues } from "../../modules/github/goal-issues.ts";
import { weeklyMilestones } from "./weekly-milestones.ts";

const requirements = [["REQ-aaaa", "GOAL-1111"], ["SPEC-aaab", "GOAL-1111"], ["REQ-bbbb", "GOAL-2222"]]
  .map(([id, goal]) => JSON.stringify({ id, goal }) + "\n").join("");

function milestones(text: string, read: typeof openGoalIssues) {
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-milestones-"));
  const file = join(dir.path, "requirements.jsonl");
  writeFileSync(file, text);
  return weeklyMilestones(file, read);
}

function report(first: (string | null)[], second: (string | null)[] = []) {
  const issues = (bodies: (string | null)[], from: number) => bodies.map((body, i) => ({ number: from + i, title: "`題` <b>", body, state: "open" }));
  const read = (ids: string[]) => openGoalIssues(ids, (method, path) => {
    assert.equal(method, "GET");
    if (path.startsWith("milestones?")) return [{ number: 8, title: "一（GOAL-1111）" }, { number: 2, title: "二（GOAL-2222）" }, { number: 7, title: "開発者体験" }];
    if (path.startsWith("issues?milestone=8&")) return issues(first, 11);
    if (path.startsWith("issues?milestone=2&")) return issues(second, 21);
    throw new Error(path);
  });
  return milestones(requirements, read);
}

test("対象の REQ に、その GOAL の要件か仕様があれば、行でも見出しでも挙げない", () => {
  assert.deepEqual(report([
    "Issue にする理由：計画した作業\r\n\r\n対象の REQ：REQ-bbbb、REQ-aaaa（管理者が確認する）\r\n",
    "- **対象の REQ**：SPEC-aaab",
    "対象の REQ（GROUP-cccc 用語）：REQ-aaaa（説明）",
    "### 対象の REQ\n\nGOAL-1111 を始める。\n\n- REQ-aaaa\n\n### やってよい範囲\n\nledger/",
    "## 対象の REQ\n\nREQ-aaaa",
  ], ["対象の REQ：REQ-bbbb"]), { summary: [], details: "" });
});

test("マイルストーンを閉じる点検のひな形に GOAL の番号を入れた Issue は、その GOAL のものだけを挙げない", () => {
  const template = readFileSync(new URL("../../../.github/ISSUE_TEMPLATE/milestone-review.md", import.meta.url), "utf8").replace(/^---\n[^]*?\n---\n/, "");
  const filled = template.replace("（GOAL の ID を書く）", "GOAL-1111 ");
  assert.notEqual(filled, template);
  assert.deepEqual(report([filled]), { summary: [], details: "" });
  const { summary } = report(["対象の REQ：GOAL-1111 を始める"], [filled]);
  assert.match(summary[0], /2 件です。.*\n {2}- #11 .*\n {2}- #21 /);
});

test("対象の REQ がないか、ほかの GOAL か、ほかの所にだけ番号がある Issue を、GOAL ごとに挙げる", () => {
  const { summary, details } = report([
    null, "REQ-aaaa のあとで決める", "対象の REQ：なし\n\nREQ-aaaa に似ている", "対象の REQ：REQ-bbbb",
    "### 対象の REQ\n\n_No response_\n\n### 影響する REQ と決定\n\nREQ-aaaa", "<!-- 対象の REQ：REQ-aaaa -->", "対象の REQ：REQ-zzzz",
  ], ["対象の REQ：SPEC-aaab"]);
  assert.deepEqual(summary, [[
    "マイルストーンにある Issue のうち、GOAL の要件につながらないものは 8 件です。要件を満たすのに要るなら本文の「対象の REQ」に番号を書き、要らなければマイルストーンから外してください。",
    ...[11, 12, 13, 14, 15, 16, 17].map(number => `  - #${number} （<code>題</code> &lt;b&gt;） GOAL-1111`),
    "  - #21 （<code>題</code> &lt;b&gt;） GOAL-2222",
  ].join("\n")]);
  assert.equal(details, "");
});

test("要件の一覧が空か壊れているときと、GitHub に届かないときは、未集計とする", () => {
  const offline = () => { throw new Error("offline"); };
  for (const result of [milestones("", () => []), milestones("{", () => []), milestones(requirements, offline), weeklyMilestones("/なし", () => [])]) {
    assert.deepEqual(result.summary, ["未集計 GOAL の要件につながらない Issue"]);
    assert.match(result.details, /未集計です/);
  }
});
