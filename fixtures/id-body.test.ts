import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { exportExpression } from "../src/external/cue.ts";
import { ID_BODY } from "../src/kernel/id.ts";

test("ID に使える文字は、定義ファイルの型と src/ で同じ", () => {
  const schema = join(import.meta.dirname, "../ledger/schema.cue");
  assert.equal(ID_BODY, JSON.parse(exportExpression([schema], "#IDBody")), "src/kernel/id.ts と ledger/schema.cue の #IDBody をそろえてください");
});
