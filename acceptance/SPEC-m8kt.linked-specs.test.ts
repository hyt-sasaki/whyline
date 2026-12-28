// SPEC-m8kt: a GOAL is finished only when the SPECs that serve its done_when are verified too.
// One test on purpose: while SPEC-m8kt is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FINISHED, UNFINISHED, completion } from "./completion.ts";

// The SPEC belongs to another GOAL: `serves` is what counts here, not its own goal.
const spec = (verify: string, extra = 'serves: ["REQ-0001"]') =>
  `nodes: "SPEC-0001": {kind: "Spec", goal: "GOAL-0002", statement: "s", verify: "${verify}", ${extra}}`;

test("完了条件は、done_when の要件につながる仕様の実装待ちと手動の確かめも見る", () => {
  const cases: [name: string, given: Parameters<typeof completion>[0], expected: typeof FINISHED | typeof UNFINISHED][] = [
    ["a tested SPEC", { lines: [spec("test")] }, FINISHED],
    ["a pending SPEC", { lines: [spec("test")], pending: "SPEC-0001" }, UNFINISHED],
    ["a manual SPEC nobody confirmed", { lines: [spec("manual")] }, UNFINISHED],
    ["a manual SPEC confirmed in the GOAL", { lines: [spec("manual")], confirmed: ["SPEC-0001"] }, FINISHED],
    ["a manual SPEC that may go either way", { lines: [spec("manual", 'serves: ["REQ-0001"], mark: "may"')] }, FINISHED],
    ["a pending SPEC that serves nothing in done_when", { lines: [spec("test", 'category: "function"')], pending: "SPEC-0001" }, FINISHED],
  ];
  for (const [name, given, expected] of cases) {
    const { fix, ...actual } = completion(given);
    assert.deepEqual(actual, expected, `${name}\n${fix}`);
  }
});
