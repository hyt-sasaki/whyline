// SPEC-32hr: the violation of a failed acceptance test has the sentence of the REQ or SPEC it belongs to.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, failing, ledger, makeRepo, runTests, violations } from "../test-support/run.ts";

test("受け入れテストが失敗すると、message にその要件か仕様の文が入る", () => {
  const nodes = [
    { id: "REQ-0003", kind: "Req", statement: "支出を足すと、合計が増える" },
    { id: "SPEC-0003", kind: "Spec", statement: "支出が 0 円なら、合計は変わらない" },
  ];
  const run = runTests(makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, ...nodes.map(({ id, kind, statement }) =>
      `nodes: "${id}": {kind: "${kind}", goal: "GOAL-0001", statement: "${statement}", verify: "test"}`)),
    ...Object.fromEntries(nodes.map(({ id }) => [`acceptance/${id}.total.test.ts`, failing])),
  }));

  assert.equal(run.status, 1, run.stderr);
  for (const { id, statement } of nodes) {
    const message = violations(run).find((v) => v.id === id)?.message ?? assert.fail(run.lines.join("\n"));
    assert.ok(message.includes(statement), message);
  }
});
