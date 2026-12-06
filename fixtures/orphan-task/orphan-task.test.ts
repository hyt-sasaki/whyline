import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { ledgerFiles, loadLedger, runRule } from "../../src/check.ts";

const here = import.meta.dirname;
const rule = join(here, "../../rules/REQ-2q76.orphan-task.rq");
const schema = join(here, "../../ledger/schema.cue");
const rows = (c: string) => runRule(loadLedger(ledgerFiles(join(here, c), schema)), rule);

test("pass: Task → Spec → Req → Goal has no violation", () => {
  assert.equal(rows("pass").length, 0);
});

test("fail: Task whose Spec has no reqs is reported", () => {
  const r = rows("fail");
  assert.equal(r.length, 1);
  assert.equal(r[0].id, "TASK-0001");
});
