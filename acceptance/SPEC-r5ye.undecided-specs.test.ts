// SPEC-r5ye: a GOAL with an undecided SPEC left is not finished. Nothing else reports one: it needs no test and no pending marker.
// One test on purpose: while SPEC-r5ye is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FINISHED, UNFINISHED, completion } from "./completion.ts";

const undecided = (id: string, goal: string, issue: number, serves = "") =>
  `nodes: "${id}": {kind: "Spec", goal: "${goal}", statement: "s", verify: "test", mark: "undecided", issue: ${issue}${serves && `, serves: ["${serves}"]`}}`;

test("未決の仕様が残る GOAL は完了条件を満たさず、done にすると決める Issue の番号が出る", () => {
  for (const [name, lines, expected, issues] of [
    ["its own SPEC, linked to nothing", [undecided("SPEC-0001", "GOAL-0001", 12)], UNFINISHED, ["#12"]],
    ["another GOAL's SPEC that serves its done_when", [undecided("SPEC-0001", "GOAL-0002", 34, "REQ-0001")], UNFINISHED, ["#34"]],
    ["two of them", [undecided("SPEC-0001", "GOAL-0001", 12, "REQ-0001"), undecided("SPEC-0002", "GOAL-0001", 34)], UNFINISHED, ["#12", "#34"]],
    ["another GOAL's SPEC, linked to nothing", [undecided("SPEC-0001", "GOAL-0002", 12)], FINISHED, []],
  ] as const) {
    const { fix, ...actual } = completion({ lines: [...lines] });
    assert.deepEqual(actual, expected, `${name}\n${fix}`);
    for (const issue of issues) assert.ok(fix.includes(issue), `${name}: ${issue} is missing from ${fix}`);
  }
});
