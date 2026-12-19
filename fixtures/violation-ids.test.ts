import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { loadGraph, runRule } from "../src/kernel/graph.ts";

const dir = import.meta.dirname;
const root = join(dir, "..");

for (const [req, rule, ids] of [
  ["REQ-mmw4", "decision-cycle", ["DEC-0001", "DEC-0002", "DEC-0003"]],
  ["REQ-zs6k", "decision-dependency", ["DEC-0002", "DEC-0003", "DEC-0005"]],
  ["REQ-d6aq", "goal-handoff", ["GOAL-0003"]],
] as const) {
  test(`${req}: 違反する決定または GOAL だけを報告する`, () => {
    const graph = loadGraph([join(root, "ledger", "schema.cue"), join(dir, req, "fail.cue")]);
    if ("diagnostic" in graph) throw new Error(graph.diagnostic);
    const hits = runRule(graph.store, join(root, "rules", `${req}.${rule}.rq`));
    assert.deepEqual(hits.map(({ id }) => id).sort(), ids);
  });
}
