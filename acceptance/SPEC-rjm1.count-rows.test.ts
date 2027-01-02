// SPEC-rjm1: pending rows, then violations, then the last line with their counts and the rules (check) or tests (test).
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, TESTED, check, decides, ledger, makeRepo, pendingMarker, req, runTests, violations, type Run } from "../test-support/run.ts";

const lastLine = (run: Run) => JSON.parse(run.lines.at(-1) ?? "{}") as Record<string, number>;
const verdicts = (run: Run) => violations(run).map(({ verdict }) => verdict);
const testFile = (...lines: string[]) => ['import { describe, test } from "node:test";', ...lines, ""].join("\n");

test("whyline check は、実装待ち、違反、最後の行の順に出し、最後の行にルールと 2 つの件数を入れる", () => {
  const run = check(makeRepo({
    "ledger/ledger.cue": ledger(
      GOAL, REQ, GROUP,
      // REQ-nwaz（ない ID を指す）は実装待ち、REQ-f8py（テストがない）は違反になる。
      `nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e"}`,
      `nodes: "REQ-nwaz": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "test"}`,
      decides("REQ-nwaz"),
      `nodes: "GROUP-0002": {kind: "Group", title: "s", reqs: ["REQ-zzzz", "REQ-yyyy"]}`,
      TESTED,
    ),
    "ledger/pending/REQ-nwaz.cue": pendingMarker("REQ-nwaz"),
  }));

  assert.deepEqual(verdicts(run), ["pending", "pending", "violation"]);
  const { rules, ...counts } = lastLine(run);
  assert.deepEqual(counts, { violations: 1, pending: 2 });
  assert.ok(Number.isInteger(rules) && rules > 0);
});

test("whyline test は、同じ順に出し、最後の行に、グループと飛ばしたテストを除いたテストの数を入れる", () => {
  const early = "REQ-0002";
  const waiting = "REQ-0003";
  const run = runTests(makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, TESTED, req(early, 'verify: "test"')),
    [`ledger/pending/${waiting}.cue`]: pendingMarker(waiting),
    [`acceptance/${waiting}.a.test.ts`]: testFile(
      'test("実装待ち 1", () => { throw new Error("まだ"); });',
      'test("実装待ち 2", () => { throw new Error("別の理由"); });',
    ),
    [`acceptance/${early}.b.test.ts`]: testFile(
      'describe("グループ", () => {',
      '  test("通る", () => {});',
      '  test("落ちる", () => { throw new Error("失敗"); });',
      '});',
      'test.skip("飛ばす", () => {});',
    ),
  }));

  // 違反は「落ちる」と「飛ばす」の 2 件。
  assert.deepEqual(verdicts(run), ["pending", "pending", "violation", "violation"]);
  assert.deepEqual(lastLine(run), { tests: 4, violations: 2, pending: 2 });
});

test("定義ファイルに誤りがあってテストを動かさないときも、0 件の項目を出す", () => {
  const run = runTests(makeRepo({ "ledger/ledger.cue": ledger('nodes: "REQ-0001": {kind: "Req"}') }));

  const { violations: wrong, ...rest } = lastLine(run);
  assert.deepEqual(rest, { tests: 0, pending: 0 });
  assert.ok(wrong > 0);
});
