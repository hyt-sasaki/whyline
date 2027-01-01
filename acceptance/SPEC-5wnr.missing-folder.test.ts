// SPEC-5wnr: a folder that was renamed or mistyped must not turn the check off.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cruise, lint, loaders, product } from "./product.ts";

test("存在しないフォルダーを指定すると、lint と依存の検査がその名前を示して落ちる", (t) => {
  const dir = product(t, loaders("src/order", "src/gone"));
  for (const [name, run] of Object.entries({ lint, cruise })) {
    const { status, all } = run(dir);
    assert.notEqual(status, 0, `${name} accepted a folder that does not exist`);
    assert.match(all, /src\/gone/, name);
  }
});
