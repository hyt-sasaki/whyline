import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { ID_BODY } from "../src/kernel/id.ts";

test("ID に使える文字は、定義ファイルの型と src/ で同じ", () => {
  const schema = join(import.meta.dirname, "../ledger/schema.cue");
  const body = execFileSync("cue", ["export", schema, "-e", "#IDBody", "--out", "json"], { encoding: "utf8" });
  assert.equal(ID_BODY, JSON.parse(body), "src/kernel/id.ts と ledger/schema.cue の #IDBody をそろえてください");
});
