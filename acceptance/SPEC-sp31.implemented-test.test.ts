// SPEC-sp31: a failed test that was implemented at the base gets no hint to mark it as pending.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, GROUP, REQ, failing, ledger, makeRepo, pendingMarker, runTests, violations } from "../test-support/run.ts";

const IMPLEMENTED = "REQ-0003";
const MARKED = "REQ-0004";
const ADDED = "REQ-0005";
const UNLOADABLE = "REQ-0006";
const passing = `import { test } from "node:test";\ntest("passes", () => {});\n`;
const file = (id: string) => `acceptance/${id}.total.test.ts`;
const marker = (id: string) => `ledger/pending/${id}.cue`;
const definitions = ledger(GOAL, REQ, GROUP, ...[IMPLEMENTED, MARKED, ADDED, UNLOADABLE].map((id) =>
  `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`));

test("実装済みのテストと、印がもうあるテストが失敗したときは、実装待ちの印を案内しない", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": definitions,
    [file(IMPLEMENTED)]: passing,
    [file(MARKED)]: failing, [marker(MARKED)]: pendingMarker(MARKED),
    // 読み込めないテストは、印があっても違反になる。
    [file(UNLOADABLE)]: 'import "./missing.ts";', [marker(UNLOADABLE)]: pendingMarker(UNLOADABLE),
  });
  writeFileSync(join(repo, file(IMPLEMENTED)), failing);
  rmSync(join(repo, marker(MARKED)));
  writeFileSync(join(repo, file(ADDED)), failing);
  const unknownBase = makeRepo({ "ledger/ledger.cue": definitions, [file(IMPLEMENTED)]: failing }, { git: false });

  const hints = (dir: string) => [...new Set(violations(runTests(dir)).map(({ id, fix }) => `${id} ${fix.includes(marker(id)) ? "案内する" : "案内しない"}`))];

  assert.deepEqual(hints(repo), [`${IMPLEMENTED} 案内しない`, `${MARKED} 案内する`, `${ADDED} 案内する`, `${UNLOADABLE} 案内しない`]);
  assert.deepEqual(hints(unknownBase), [`${IMPLEMENTED} 案内する`]);
});
