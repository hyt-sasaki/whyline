import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { loadGraph, runRule } from "../src/kernel/graph.ts";

const dir = import.meta.dirname;
const root = join(dir, "..");

for (const [req, rule, ids] of [
  ["REQ-mmw4", "decision-cycle", ["DEC-0001", "DEC-0002", "DEC-0003"]],
  ["REQ-zs6k", "decision-dependency", ["DEC-0002", "DEC-0003", "DEC-0005"]],
  ["REQ-d6aq", "goal-handoff", ["GOAL-0003", "GOAL-0006"]],
  ["REQ-7hcx", "goal-completion", ["GOAL-0001", "GOAL-0002", "GOAL-0003", "GOAL-0004", "GOAL-0005"]],
  ["REQ-eqx7", "characteristic-rank", ["CHAR-0001", "CHAR-0002"]],
  ["REQ-v8wg", "characteristic-revisit", ["CHAR-0001", "CHAR-0002", "CHAR-0003", "CHAR-0004"]],
] as const) {
  test(`${req}: 違反する決定または GOAL だけを報告する`, () => {
    const graph = loadGraph([join(root, "ledger", "schema.cue"), join(dir, req, "fail.cue")]);
    if ("diagnostic" in graph) throw new Error(graph.diagnostic);
    const hits = runRule(graph.store, join(root, "rules", `${req}.${rule}.rq`));
    assert.deepEqual(hits.map(({ id }) => id).sort(), ids);
  });
}

test("REQ-d6aq: active の GOAL があれば着手できる GOAL を報告しない", () => {
  const graph = loadGraph([join(root, "ledger", "schema.cue"), join(dir, "REQ-d6aq", "active.cue")]);
  if ("diagnostic" in graph) throw new Error(graph.diagnostic);
  assert.deepEqual(runRule(graph.store, join(root, "rules", "REQ-d6aq.goal-handoff.rq")), []);
});
