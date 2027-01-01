// SPEC-sp31: a failed test that was implemented at the base gets no hint to mark it as pending.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, GROUP, REQ, failing, ledger, makeRepo, pendingMarker, runTests, violations } from "./run.ts";

const IMPLEMENTED = "REQ-0003";
const MARKED = "REQ-0004";
const ADDED = "REQ-0005";
const passing = `import { test } from "node:test";\ntest("passes", () => {});\n`;
const file = (id: string) => `acceptance/${id}.total.test.ts`;
const marker = (id: string) => `ledger/pending/${id}.cue`;
const definitions = ledger(GOAL, REQ, GROUP, ...[IMPLEMENTED, MARKED, ADDED].map((id) =>
  `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`));

test("実装済みのテストが失敗したときだけ、実装待ちの印を案内しない", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": definitions,
    [file(IMPLEMENTED)]: passing,
    [file(MARKED)]: failing, [marker(MARKED)]: pendingMarker(MARKED),
  });
  writeFileSync(join(repo, file(IMPLEMENTED)), failing);
  rmSync(join(repo, marker(MARKED)));
  writeFileSync(join(repo, file(ADDED)), failing);
  const unknownBase = makeRepo({ "ledger/ledger.cue": definitions, [file(IMPLEMENTED)]: failing }, { git: false });

  const hinted = (dir: string) => violations(runTests(dir)).filter(({ id, fix }) => fix.includes(marker(id))).map(({ id }) => id);

  assert.deepEqual(hinted(repo), [MARKED, ADDED]);
  assert.deepEqual(hinted(unknownBase), [IMPLEMENTED]);
});
