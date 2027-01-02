import assert from "node:assert/strict";
import { test } from "node:test";
import { check, ledger, makeRepo, violations } from "../test-support/run.ts";

const goal = (id: string, fields: string) =>
  `nodes: "${id}": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b", ${fields}}`;
const premise = `{text: "スマホで見る", source: "#1"}`;
const confirmed = `{text: "店員が使う", source: "#1", confirmed: true}`;
const list = (...premises: string[]) => `[${premises.join(", ")}]`;

// 正しい GOAL と誤った GOAL を 1 つの定義ファイルに並べ、検査を 1 回だけ動かす。
const run = check(makeRepo({
  "ledger/goals.cue": ledger(
    goal("GOAL-0001", `usage: ${list(confirmed, premise, premise, premise)}, direction: ${list(confirmed, premise, premise)}`),
    goal("GOAL-0002", `usage: ${list(premise)}`),
    goal("GOAL-0003", `direction: ${list(premise)}`),
    goal("GOAL-000a", `usage: ${list(premise, premise, premise, premise, premise)}`),
    goal("GOAL-000b", `direction: ${list(premise, premise, premise, premise)}`),
    goal("GOAL-000c", `usage: [{source: "#1"}]`),
    goal("GOAL-000d", `direction: [{text: "スマホで見る"}]`),
    goal("GOAL-000e", `usage: [{text: "スマホで見る", source: "#1", confirmed: false}]`),
  ),
}));
const wrong = new Set(violations(run).filter(({ rule }) => rule === "REQ-gcs4").map(({ id }) => id));

test("GOAL に、usage を 4 件、direction を 3 件まで書ける。片方だけでも、人の確認を省いても、違反にならない", () => {
  assert.equal(run.status, 1, run.stderr);
  for (const id of ["GOAL-0001", "GOAL-0002", "GOAL-0003"]) assert.ok(!wrong.has(id), run.lines.join("\n"));
});

test("件数の超過、text か source の書き忘れ、confirmed の false は、書いた GOAL の違反になる", () => {
  for (const id of ["GOAL-000a", "GOAL-000b", "GOAL-000c", "GOAL-000d", "GOAL-000e"]) assert.ok(wrong.has(id), run.lines.join("\n"));
});
