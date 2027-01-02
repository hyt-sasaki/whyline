// SPEC-fk92: one violation is one JSON line (rule, verdict, id, message, fix).
// Exit code 0 = none found, 1 = violations, 2 = cannot evaluate.
// When check exits 2 is up to the REQs that state the conditions (SPEC-zdez), and their tests check it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, GROUP, check, decides, ledger, makeRepo, violations, type Run } from "./run.ts";

function assertSummary(run: Run, count: number) {
  const summary = JSON.parse(run.lines[run.lines.length - 1]);
  assert.deepEqual(Object.keys(summary).sort(), ["rules", "violations"]);
  assert.ok(Number.isInteger(summary.rules));
  assert.equal(summary.violations, count);
}

test("定義ファイルに違反がないと、終了コードは 0 で、集計の 1 行だけを出す", () => {
  const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP) }));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.lines.length, 1, "summary line only");
  assertSummary(run, 0);
});

test("同じルールの違反が 2 件あると、終了コードは 1 で、違反ごとの JSON 1 行と、最後に集計を出す", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(
      GOAL, REQ, GROUP,
      `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-zzzz", statement: "s", verify: "manual"}`,
      `nodes: "REQ-0003": {kind: "Req", goal: "GOAL-yyyy", statement: "s", verify: "manual"}`,
      decides("REQ-0002", "REQ-0003"),
    ),
  });
  const run = check(repo);
  assert.equal(run.status, 1, run.stderr);
  const vs = violations(run);
  assert.equal(vs.length, 2);
  assert.deepEqual(vs.map((v) => v.id).sort(), ["REQ-0002", "REQ-0003"]);
  for (const v of vs) {
    assert.equal(v.rule, "REQ-nwaz");
    assert.equal(v.verdict, "violation");
    for (const key of ["message", "fix"] as const) {
      assert.equal(typeof v[key], "string", key);
      assert.notEqual(v[key], "", key);
    }
  }
  assertSummary(run, vs.length);
});
