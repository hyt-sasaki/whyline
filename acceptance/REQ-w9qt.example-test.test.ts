// REQ-w9qt: the acceptance test that comes with the 3-layer sample. A product copies it, and it has to notice
// the 3 ways the check stops meaning anything: code that breaks it, settings that find nothing, and files it never read.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { KIT } from "./run.ts";
import { product, runTest, type Changes } from "./product.ts";

/** The sample's settings with one of its rules taken out. */
const without = (rule: string) => `module.exports = require("@whyline/kit/config/layers/dependency-cruiser.cjs")(["src/order"])
  .then(({ options, forbidden }) => ({ options, forbidden: forbidden.filter(({ name }) => !name.endsWith("/${rule}")) }));\n`;

test("the sample's own acceptance test passes on a clean product and fails when the check is broken", (t) => {
  const file = "acceptance/REQ-0001.layers.test.ts";
  const example = readFileSync(join(KIT, "config/layers/example.test.ts"), "utf8");
  assert.equal(example.match(/^test\(/gm)?.length, 1, "one test() on purpose: a pending REQ needs every test to fail");
  const tryWith = (changes: Changes) => runTest(product(t, { [file]: example, ...changes }), file);

  const clean = tryWith({});
  assert.equal(clean.status, 0, clean.all);

  const broken: [name: string, changes: Changes, says: RegExp][] = [
    ["the product's code breaks a layer",
      { "src/order/app/x.ts": `import { fileStore } from "../adapters/file-store.ts";\nexport const x = fileStore;\n` }, /src\/order\/app\/x\.ts/],
    ["the product's code has too many branches",
      { "src/order/app/x.ts": `export const x = (n: number) => (n > 2 ? "many" : n > 1 ? "two" : "one");\n` }, /src\/order\/app\/x\.ts/],
    ["the dependency settings find nothing",
      { ".dependency-cruiser.cjs": `module.exports = { options: { tsPreCompilationDeps: true, tsConfig: { fileName: "tsconfig.json" } } };\n` }, /./],
    // One rule lost is as bad as all of them: each has its own example.
    ...["public-entry", "domain-only", "app-dependencies", "no-cycles"].map((rule): [string, Changes, RegExp] => [
      `the dependency settings lost ${rule}`, { ".dependency-cruiser.cjs": without(rule) }, new RegExp(rule)]),
    ["the lint settings find nothing", { "oxlint.config.ts": "export default {};\n" }, /./],
    // The folders are there, but the code is not in them.
    ["the code moved away", {
      "src/order": null, "src/order/app/.gitkeep": "", "src/order/adapters/.gitkeep": "", "src/order/domain/.gitkeep": "",
      "src/notes": null, "src/main.ts": `console.log("moved");\n`,
    }, /src\/order/],
  ];
  for (const [name, changes, says] of broken) {
    const r = tryWith(changes);
    assert.notEqual(r.status, 0, name);
    assert.match(r.all, says, name);
  }
});
