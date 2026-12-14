import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadGraph, ruleReq, runRule } from "../src/kernel/graph.ts";

const root = join(import.meta.dirname, "..");
const rules = join(root, "rules");
const schema = join(root, "ledger", "schema.cue");

for (const name of readdirSync(rules).filter((file) => file.endsWith(".rq")).sort()) {
  test(`${name}: pass.cue は違反なし、fail.cue は違反あり`, () => {
    const req = ruleReq(name);
    assert.ok(req, `${name}: rule filename must start with a REQ ID`);
    for (const [file, pass] of [["pass.cue", true], ["fail.cue", false]] as const) {
      const path = join(import.meta.dirname, req, file);
      const graph = loadGraph([schema, path]);
      if ("diagnostic" in graph) throw new Error(graph.diagnostic);
      const count = runRule(graph.store, join(rules, name)).length;
      assert.equal(count === 0, pass, `${req}/${file}: 違反 ${count} 件`);
    }
  });
}
