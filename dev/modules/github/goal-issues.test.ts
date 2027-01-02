import assert from "node:assert/strict";
import { test } from "node:test";
import { openGoalIssues } from "./goal-issues.ts";

const milestone = { number: 7, title: "初回（GOAL-1234）" };
const issue = { number: 43, title: "点検", body: null, state: "open" };

test("題にある GOAL ごとに全ページを読み、PR と閉じた Issue を除く", () => {
  const results = openGoalIssues(["GOAL-1234", "GOAL-5678"], (method, path) => {
    assert.equal(method, "GET");
    switch (path) {
      case "milestones?state=all&per_page=100&page=1":
        return Array.from({ length: 100 }, (_, i) => ({ number: i + 10, title: "GOAL-12345" }));
      case "milestones?state=all&per_page=100&page=2":
        return [milestone, { number: 8, title: "GOAL-5678 の点検" }];
      case "issues?milestone=7&state=open&per_page=100&page=1":
        return Array.from({ length: 100 }, (_, i) => ({ ...issue, number: i + 100, pull_request: {} }));
      case "issues?milestone=7&state=open&per_page=100&page=2":
        return [issue, { ...issue, number: 44, state: "closed" }];
      case "issues?milestone=8&state=open&per_page=100&page=1":
        return [];
      default: assert.fail(path);
    }
  });
  assert.deepEqual(results, [{ goal: "GOAL-1234", issues: [issue] }, { goal: "GOAL-5678", issues: [] }]);
});

test("題で 1 件に決まらないときも、Issue の応答が欠けたときも、残り 0 件にしない", () => {
  assert.throws(() => openGoalIssues(["GOAL-1234"], () => []), /GOAL-1234.*0 件/);
  assert.throws(() => openGoalIssues(["GOAL-1234"], () => [milestone, { ...milestone, number: 8 }]), /GOAL-1234.*2 件/);
  assert.throws(() => openGoalIssues(["GOAL-1234"], (_, path) =>
    path.startsWith("milestones?") ? [milestone] : [{ ...issue, body: undefined }]), /本文を読み取れません/);
});
