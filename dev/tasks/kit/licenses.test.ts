import assert from "node:assert/strict";
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { licenses } from "./licenses.ts";

test("自分の文、読み込む元のパッケージの文、手で置いた文の順に使い、どれもないパッケージの名前を挙げて失敗する", () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-licenses-"));
  const modules = join(temp.path, "node_modules");
  const extra = join(temp.path, "extra");
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(temp.path, file)), { recursive: true });
    writeFileSync(join(temp.path, file), text);
  };
  const add = (name: string, more = {}) =>
    write(`node_modules/${name}/package.json`, JSON.stringify({ name, version: "1.0.0", license: "MIT", ...more }));
  add("parser", { optionalDependencies: { "@parser/linux": "1.0.0" } });
  write("node_modules/parser/LICENSE", "parser の文\n");
  write("node_modules/parser/esm/package.json", '{"type":"module"}');
  add("@parser/linux");
  add("graph");
  add("parser/node_modules/@in/side", { name: "@in/side" });
  write("node_modules/parser/node_modules/@in/side/license.md", "内側の文\n");

  assert.throws(() => licenses(modules, extra), /ライセンス文のないパッケージがあります：graph 1\.0\.0（MIT）。/);

  write("extra/graph.txt", "graph の文\n");
  assert.deepEqual(licenses(modules, extra).split(`\n${"-".repeat(80)}\n\n`), [
    "@parser/linux 1.0.0（MIT）\n\nparser の文\n",
    "graph 1.0.0（MIT）\n\ngraph の文\n",
    "parser 1.0.0（MIT）\n\nparser の文\n",
    "@in/side 1.0.0（MIT）\n\n内側の文\n",
  ]);
});
