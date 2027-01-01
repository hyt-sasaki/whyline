// REQ-w9qt: a new version of the kit brings its rules to a product that did not change a file.
// The new version is played by replacing the installed settings: there is no second version to install yet.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { badDependencies, lintErrors, product, typeCheck } from "./product.ts";

test("キットを新しいバージョンに替えると、増えたルールが利用者のコードにも効く", (t) => {
  const dir = product(t, {
    "src/notes/first.ts": `import { title } from "./title.ts";\nconst all = [title];\nexport const first = () => { console.log(all[0].length); };\n`,
  });
  assert.deepEqual([badDependencies(dir), lintErrors(dir), typeCheck(dir).status], [[], [], 0]);

  const newVersion = {
    "dist/config/layers/dependency-cruiser.mjs": `export default () => ({ options: { tsPreCompilationDeps: true }, forbidden: [
  { name: "new-rule", severity: "error", comment: "fix", from: { path: "^src/notes/first" }, to: {} }] });\n`,
    "dist/config/layers/oxlint.mjs": `export default () => ({ rules: { "no-console": "error" } });\n`,
    "config/tsconfig.json": `{ "compilerOptions": { "target": "esnext", "module": "nodenext", "noEmit": true, "strict": true,
  "allowImportingTsExtensions": true, "types": ["node"], "noUncheckedIndexedAccess": true } }\n`,
  };
  for (const [file, body] of Object.entries(newVersion)) writeFileSync(join(dir, "node_modules/@whyline/kit", file), body);

  assert.deepEqual(badDependencies(dir), ["src/notes/first.ts -> src/notes/title.ts"]);
  assert.ok(lintErrors(dir).includes("src/notes/first.ts eslint(no-console)"));
  assert.match(typeCheck(dir).all, /src\/notes\/first\.ts\(3,.*TS2532/);
});
