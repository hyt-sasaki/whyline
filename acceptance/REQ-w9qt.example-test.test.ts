// REQ-w9qt: the acceptance test that comes with the 3-layer sample. A product copies it, and it has to notice
// the 3 ways the check stops meaning anything: code that breaks it, settings that find nothing, and files it never read.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { KIT, tempDir } from "../test-support/run.ts";
import { product, runTest, type Changes } from "./product.ts";

/** The sample's settings with one of its rules taken out. */
const without = (rule: string) => `import layers from "./apm_modules/hyt-sasaki/whyline/apm/config/layers/dependency-cruiser.mts";
const { options, forbidden } = await layers(["src/order"]);
export default { options, forbidden: forbidden.filter(({ name }) => !name.endsWith("/${rule}")) };\n`;

test("サンプルの受け入れテストは、違反のないリポジトリで通り、検査が働かなくなると落ちる", (t) => {
  const file = "acceptance/REQ-0001.layers.test.ts";
  const example = readFileSync(join(KIT, "apm/config/layers/example.test.ts"), "utf8");
  assert.equal(example.match(/^test\(/gm)?.length, 1, "one test() on purpose: a pending REQ needs every test to fail");
  const clean = runTest(product(t, { [file]: example }), file);
  assert.equal(clean.status, 0, clean.all);

  const broken: [name: string, changes: Changes, says: RegExp][] = [
    ["the product's code breaks a layer",
      { "src/order/app/x.ts": `import { fileStore } from "../adapters/file-store.ts";\nexport const x = fileStore;\n` }, /src\/order\/app\/x\.ts/],
    ["the product's code has too many branches",
      { "src/order/app/x.ts": `export const x = (n: number) => (n > 2 ? "many" : n > 1 ? "two" : "one");\n` }, /src\/order\/app\/x\.ts/],
    ["the dependency settings find nothing",
      { ".dependency-cruiser.ts": `export default { options: { tsPreCompilationDeps: true, tsConfig: { fileName: "tsconfig.json" } } };\n` }, /./],
    // One rule lost is as bad as all of them: each has its own example.
    ...["public-entry", "domain-only", "app-dependencies", "no-cycles"].map((rule): [string, Changes, RegExp] => [
      `the dependency settings lost ${rule}`, { ".dependency-cruiser.ts": without(rule) }, new RegExp(rule)]),
    ["the lint settings find nothing", { "oxlint.config.ts": "export default {};\n" }, /./],
    // The folders are there, but the code is not in them.
    ["the code moved away", {
      "src/order": null, "src/order/app/.gitkeep": "", "src/order/adapters/.gitkeep": "", "src/order/domain/.gitkeep": "",
      "src/notes": null, "src/main.ts": `console.log("moved");\n`,
    }, /src\/order/],
  ];
  // Run the unmodified sample in a fresh process per product, with a single Node
  // test runner. The sample stops at the first assertion, so keep the faults separate.
  const cases = broken.map(([name, changes, says]) => {
    const dir = product(t, { [file]: example, ...changes,
      "layers.mjs": `process.chdir(import.meta.dirname);\nawait import("./${file}");\n`,
    });
    return { name, says, entry: join(dir, "layers.mjs"), file: join(dir, file) };
  });
  // One nonzero exit is not enough. Match the actual failure of each file to its example.
  const reporter = join(tempDir("reporter"), "failures.mjs");
  writeFileSync(reporter, `export default async function* failures(events) {
  for await (const { type, data } of events) {
    if (type === "test:fail" && data.details.error.failureType === "testCodeFailure") {
      yield JSON.stringify([data.file, data.details.error.message]) + "\\n";
    }
  }
}\n`);
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const r = spawnSync(process.execPath, ["--test", "--test-reporter", reporter, ...cases.map(({ entry }) => entry)], {
    env, encoding: "utf8", timeout: 60_000,
  });
  assert.ifError(r.error);
  const failures = new Map(r.stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line) as [string, string]));
  for (const { name, says, file } of cases) {
    const message = failures.get(file);
    assert.ok(message, `${name}: no test failure for ${file}\n${r.stderr}`);
    assert.match(message, says, `${name}: ${message}`);
  }
  assert.equal(r.status, 1, r.stderr);
});
