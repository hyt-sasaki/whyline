// SPEC-bst4: a top or guarded characteristic names at least one REQ, SPEC or VIEW that keeps it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, assertClean, check, ledger, makeRepo, violations } from "../test-support/run.ts";

const run = (characteristics: Record<string, string>, ...lines: string[]) => check(makeRepo({
  "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, ...lines, ...Object.entries(characteristics).map(([id, fields]) =>
    `nodes: "${id}": {kind: "Characteristic", name: "n", scenario: "s", importance: "high", difficulty: "high", concerns: ["GOAL-0001"], ${fields}}`)),
}));

test("守らせるものがない top と guarded は、特性ごとに 1 件の違反になる", () => {
  const unguarded = {
    "CHAR-0001": 'status: "guarded"',
    "CHAR-0002": 'status: "guarded", checked_by: []',
    "CHAR-0003": 'status: "top", rank: 1',
    "CHAR-0004": 'status: "top", rank: 2, checked_by: []',
  };
  const found = violations(run(unguarded));

  assert.deepEqual(found.map(({ id }) => id).sort(), Object.keys(unguarded));
  for (const { message } of found) assert.match(message, /checked_by/);
});

test("守らせるものがある top と guarded、守らせるものがない given_up は、検査に通る", () => {
  assertClean(run({
    "CHAR-0001": 'status: "top", rank: 1, checked_by: ["REQ-0001"]',
    "CHAR-0002": 'status: "guarded", checked_by: ["REQ-0001"]',
    "CHAR-0003": 'status: "given_up"',
  }, 'nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", revisit_if: "r", depends_on: ["CHAR-0003"]}'));
});
