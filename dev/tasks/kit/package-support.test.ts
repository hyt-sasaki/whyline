import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import pkg from "../../../package.json" with { type: "json" };

test("README に package.json と同じ Node.js の下限と対応 OS がある", () => {
  const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
  for (const value of [pkg.engines.node, ...pkg.os]) {
    assert.ok(readme.includes("`" + value + "`"), `README.md の動作環境に、package.json と同じ \`${value}\` を書いてください。`);
  }
});
