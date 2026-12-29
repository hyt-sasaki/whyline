import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import pkg from "../package.json" with { type: "json" };

const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

test("README と package.json の Node.js の下限が一致する", () => {
  const version = /^- Node\.js (\d+\.\d+\.\d+) 以上$/m.exec(readme)?.[1];
  assert.ok(version, "README.md の動作環境に Node.js の下限を「x.y.z 以上」と書いてください。");
  assert.equal(pkg.engines.node, `>=${version}`);
});

test("README と package.json の対応 OS が一致する", () => {
  const names = /^- 対応 OS は (.+) のみ（Windows は非対応）$/m.exec(readme)?.[1];
  assert.ok(names, "README.md の動作環境に対応 OS と Windows が非対応であることを書いてください。");
  const platforms = new Map([["Linux", "linux"], ["macOS", "darwin"]]);
  const expected = names.split(" と ").map(name =>
    platforms.get(name) ?? assert.fail(`README.md の「${name}」に対応する OS 名がありません。`));
  assert.deepEqual(pkg.os.toSorted(), expected.sort());
});
