// SPEC-4wd7: the impact list goes on from the nodes REQ-e3mf reaches, through `serves` and through the IDs a SPEC's text names.
// One test on purpose: while SPEC-4wd7 is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { query, reqs } from "./query.ts";
import { ledger, makeRepo } from "./run.ts";

const goal = (id: string) => `nodes: "${id}": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}`;
const req = (id: string, statement = "s") =>
  `nodes: "${id}": {kind: "Req", goal: "GOAL-0002", statement: "${statement}", verify: "manual"}`;
const spec = (id: string, statement: string, serves = "") =>
  `nodes: "${id}": {kind: "Spec", goal: "GOAL-0002", statement: "${statement}", verify: "manual"${serves && `, serves: ["${serves}"]`}}`;

test("query impact は、要件につながる仕様と、番号を文に書いている仕様を、見つからなくなるまでたどる", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(
      goal("GOAL-0001"), goal("GOAL-0002"),
      `nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}`,
      // REQ-0001 <-serves- SPEC-0001 <-names- SPEC-0002 <-names- SPEC-0003, and SPEC-0004 names REQ-0001 itself.
      spec("SPEC-0001", "s", "REQ-0001"), spec("SPEC-0002", "SPEC-0001 に従う", "REQ-0002"),
      spec("SPEC-0003", "SPEC-0002 と SPEC-0005 に従う"), spec("SPEC-0004", "REQ-0001 のとき"),
      // Two SPECs that name each other must not keep the walk going.
      spec("SPEC-0005", "SPEC-0006 に従う"), spec("SPEC-0006", "SPEC-0005 に従う"),
      // A requirement's own text makes no link, and neither does the requirement a listed SPEC serves.
      req("REQ-0002"), req("REQ-0003", "SPEC-0001 に従う"),
    ),
  });
  for (const [from, expected] of [
    ["REQ-0001", ["REQ-0001", "SPEC-0001", "SPEC-0002", "SPEC-0003", "SPEC-0004"]],
    ["GOAL-0001", ["REQ-0001", "SPEC-0001", "SPEC-0002", "SPEC-0003", "SPEC-0004"]],
    ["SPEC-0002", ["SPEC-0002", "SPEC-0003"]],
    ["SPEC-0005", ["SPEC-0003", "SPEC-0005", "SPEC-0006"]],
    ["REQ-0003", ["REQ-0003"]],
  ] as const) {
    const result = query(repo, "impact", from);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(reqs(result), expected, `${from}\n${result.lines.join("\n")}`);
  }
});
