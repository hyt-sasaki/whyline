// REQ-a7jj: in a module with a domain/ folder, dependencies only go adapters -> app -> domain, and domain does no I/O.
// One test on purpose: while the REQ is pending every pending test must fail, and the passing sample alone could pass.
import assert from "node:assert/strict";
import { test } from "node:test";
import { badDependencies, cruise, product, type Changes } from "./product.ts";

const FILE = "src/order/adapters/file-store.ts";

test("a dependency against adapters -> app -> domain, or I/O in domain, is rejected", (t) => {
  const sample = product(t);
  assert.deepEqual(badDependencies(sample), []);
  assert.equal(cruise(sample).status, 0);

  const bad: [name: string, changes: Changes, expected: string][] = [
    ["app imports adapters", { "src/order/app/x.ts": `import { fileStore } from "../adapters/file-store.ts";\nexport const x = fileStore;\n` },
      `src/order/app/x.ts -> ${FILE}`],
    ["only for a type", { "src/order/app/x.ts": `import type { fileStore } from "../adapters/file-store.ts";\nexport type X = typeof fileStore;\n` },
      `src/order/app/x.ts -> ${FILE}`],
    ["with a dynamic import", { "src/order/app/x.ts": `export const x = () => import("../adapters/file-store.ts");\n` },
      `src/order/app/x.ts -> ${FILE}`],
    ["in a nested folder", { "src/order/app/pay/x.ts": `export { fileStore } from "../../adapters/file-store.ts";\n` },
      `src/order/app/pay/x.ts -> ${FILE}`],
    // x.ts is not exported from the entry, so this is not a cycle.
    ["app reaches adapters through its own public entry", { "src/order/app/x.ts": `import { fileStore } from "../index.ts";\nexport const x = fileStore;\n` },
      "src/order/app/x.ts -> src/order/index.ts"],
    ["domain imports app", { "src/order/domain/x.ts": `import type { OrderStore } from "../app/show-order.ts";\nexport type X = OrderStore;\n` },
      "src/order/domain/x.ts -> src/order/app/show-order.ts"],
    ["domain imports a Node.js module", { "src/order/domain/x.ts": `import { readFile } from "node:fs/promises";\nexport const x = readFile;\n` },
      "src/order/domain/x.ts -> fs/promises"],
    ["domain imports a package", { "src/order/domain/x.ts": `import { get } from "http-lib";\nexport const x = get;\n`,
      "node_modules/http-lib/package.json": `{ "name": "http-lib", "version": "1.0.0", "main": "index.js" }`,
      "node_modules/http-lib/index.js": "exports.get = () => 1;\n" }, "src/order/domain/x.ts -> node_modules/http-lib/index.js"],
    ["domain imports another module", { "src/order/domain/x.ts": `import { page } from "../../notes/index.ts";\nexport const x = page;\n`,
      "src/notes/app/page.ts": `export const page = 1;\n` }, "src/order/domain/x.ts -> src/notes/index.ts"],
    ["a module added later", { "src/stock/domain/x.ts": `import "../adapters/y.ts";\n`, "src/stock/adapters/y.ts": "export {};\n" },
      "src/stock/domain/x.ts -> src/stock/adapters/y.ts"],
  ];
  for (const [name, changes, expected] of bad) {
    const dir = product(t, changes);
    assert.deepEqual(badDependencies(dir), [expected], name);
  }
  assert.notEqual(cruise(product(t, bad[0][1])).status, 0);

  // dependency-cruiser exits 0 when it has no parser for TypeScript and so analyses nothing.
  // The kit's settings must not let that look like a pass.
  const blind = product(t, { ...bad[0][1], "node_modules/typescript": null, "node_modules/@swc": null });
  assert.notEqual(cruise(blind, "--preserve-symlinks", "--preserve-symlinks-main").status, 0, "nothing was analysed");
});
