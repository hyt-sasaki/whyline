import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesPrefix, prefixesOf, readTable } from "../../../src/kernel/paths.ts";
import { distribution } from "./distribution.ts";

function repositoryKinds() {
  const { kinds } = readTable(["ledger/schema.cue", "ledger/paths.cue"]);
  const rows = prefixesOf(kinds);
  const kindOf = (path: string) => rows.find(([prefix]) => matchesPrefix(path, prefix))?.[1] ?? "development";
  return { kinds, kindOf };
}

test("ledger/schema.cue は product に、配らない .apm/ のスキルは development に分類する", () => {
  const { kinds } = repositoryKinds();
  assert.equal(kinds["ledger/"], "spec");
  assert.equal(kinds["ledger/schema.cue"], "product");
  assert.equal(kinds["apm/"], "product");
  assert.equal(kinds[".apm/"], undefined);
});

test("product に分類する行は、package.json の files と、別に配る apm/ のスキルに一致する", () => {
  const { kinds, kindOf } = repositoryKinds();
  const { sources: shipped } = distribution();
  // A shipped directory can already be covered by a parent, as src/template is by src/.
  for (const path of shipped) assert.equal(kindOf(path), "product", path);
  for (const [path, kind] of Object.entries(kinds)) {
    if (kind === "product") assert.ok(shipped.has(path), `unexpected product row: ${path}`);
  }
});

test("配布する JavaScript と JSON から、元のファイルが分かる", () => {
  const { sources } = distribution([{ path: "dist/main.js" }, { path: "dist/kernel/permissions.json" }]);
  assert.ok(sources.has("src/main.ts"));
  assert.ok(sources.has("src/kernel/permissions.json"));
});
