import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadGraph, ruleReq, runRule } from "../src/kernel/graph.ts";

const root = join(import.meta.dirname, "..");
const rules = join(root, "rules");
const schema = join(root, "ledger", "schema.cue");
const tests = readdirSync(join(root, "acceptance"));

for (const name of readdirSync(rules).filter((file) => file.endsWith(".rq")).sort()) {
  test(`${name}:受け入れテストがあり、pass.cue は違反なし、fail.cue は違反あり`, () => {
    const req = ruleReq(name);
    assert.ok(req, `${name}: rule filename must start with a REQ ID`);
    // The test also proves that the ID exists: a test named for an unknown ID is a REQ-nwaz violation.
    assert.ok(tests.some((test) => ruleReq(test) === req), `acceptance/${req}.<確かめること>.test.ts を置いてください`);
    for (const [file, pass] of [["pass.cue", true], ["fail.cue", false]] as const) {
      const path = join(import.meta.dirname, req, file);
      const graph = loadGraph([schema, path]);
      if ("diagnostic" in graph) throw new Error(graph.diagnostic);
      const count = runRule(graph.store, join(rules, name)).length;
      assert.equal(count === 0, pass, `${req}/${file}: 違反 ${count} 件`);
    }
  });
}
