// REQ-w9qt: the 3-layer sample for dependencies. It applies to the folders the product names, and to nothing else.
// One test on purpose: while the REQ is pending every pending test must fail, and the passing sample alone could pass.
import assert from "node:assert/strict";
import { test } from "node:test";
import { badDependencies, cruise, loaders, product, type Changes } from "./product.ts";

const STORE = "src/order/adapters/file-store.ts";

test("dependencies against the 3 layers are rejected in the folders the product names", (t) => {
  const sample = product(t);
  assert.deepEqual(badDependencies(sample), []);
  assert.equal(cruise(sample).status, 0);

  // One rejected import per file. The product names src/order only.
  const bad: Record<string, [body: string, to: string]> = {
    "src/order/app/value.ts": [`import { fileStore } from "../adapters/file-store.ts";\nexport const x = fileStore;\n`, STORE],
    "src/order/app/type-only.ts": [`import type { fileStore } from "../adapters/file-store.ts";\nexport type X = typeof fileStore;\n`, STORE],
    "src/order/app/dynamic.ts": [`export const x = () => import("../adapters/file-store.ts");\n`, STORE],
    "src/order/app/pay/nested.ts": [`export { fileStore } from "../../adapters/file-store.ts";\n`, STORE],
    // The entry exports adapters, so app reaches them through it. No cycle: the entry does not import this file.
    "src/order/app/own-entry.ts": [`import { fileStore } from "../index.ts";\nexport const x = fileStore;\n`, "src/order/index.ts"],
    "src/order/domain/up.ts": [`import type { OrderStore } from "../app/show-order.ts";\nexport type X = OrderStore;\n`, "src/order/app/show-order.ts"],
    "src/order/domain/node.ts": [`import { readFile } from "node:fs/promises";\nexport const x = readFile;\n`, "fs/promises"],
    "src/order/domain/package.ts": [`import { get } from "http-lib";\nexport const x = get;\n`, "node_modules/http-lib/index.js"],
    "src/order/domain/module.ts": [`import { title } from "../../notes/title.ts";\nexport const x = title;\n`, "src/notes/title.ts"],
    // From outside, only the entry may be imported. An index.ts further down is not the entry.
    "src/notes/inside.ts": [`import type { Order } from "../order/domain/order.ts";\nexport type X = Order;\n`, "src/order/domain/order.ts"],
    "src/notes/deeper-index.ts": [`export { showOrder } from "../order/app/index.ts";\n`, "src/order/app/index.ts"],
    "src/top.ts": [`import { showOrder } from "./order/app/show-order.ts";\nconsole.log(showOrder);\n`, "src/order/app/show-order.ts"],
  };
  // The same shapes in folders the product did not name. "src/orders" starts with "src/order".
  const unnamed: Changes = Object.fromEntries(["orders", "stock"].flatMap((name) => [
    [`src/${name}/domain/x.ts`, `import { readFile } from "node:fs/promises";\nexport { y } from "../adapters/y.ts";\nexport const x = readFile;\n`],
    [`src/${name}/adapters/y.ts`, `import { a } from "./a.ts";\nexport const y = () => a;\n`],
    [`src/${name}/adapters/a.ts`, `import { y } from "./y.ts";\nexport const a = () => y;\n`],
    [`src/order/app/from-${name}.ts`, `export { x } from "../../${name}/domain/x.ts";\n`],
  ]));
  const files: Changes = {
    ...Object.fromEntries(Object.entries(bad).map(([file, [body]]) => [file, body])),
    ...unnamed,
    "src/order/app/index.ts": `export { showOrder } from "./show-order.ts";\n`,
    "node_modules/http-lib/package.json": `{ "name": "http-lib", "version": "1.0.0", "main": "index.js" }`,
    "node_modules/http-lib/index.js": "exports.get = () => 1;\n",
  };
  const expected = Object.entries(bad).map(([from, [, to]]) => `${from} -> ${to}`).sort();
  assert.deepEqual(badDependencies(product(t, files)), expected);
  assert.notEqual(cruise(product(t, files)).status, 0);

  // Named, the same folder is checked too.
  const both = badDependencies(product(t, { ...files, ...loaders("src/order", "src/stock") }));
  assert.ok(both.includes("src/stock/domain/x.ts -> src/stock/adapters/y.ts"), both.join("\n"));
  assert.ok(both.includes("src/order/app/from-stock.ts -> src/stock/domain/x.ts"), both.join("\n"));
  assert.ok(!both.some((edge) => edge.startsWith("src/orders/")), both.join("\n"));

  // A cycle through a named folder. Each import on its own is allowed: both go through the entry.
  // dependency-cruiser names one of the imports in the circle, not a fixed one.
  const circle = ["src/order/adapters/file-store.ts", "src/order/index.ts", "src/stock/index.ts"];
  const found = badDependencies(product(t, {
    "src/stock/index.ts": `import { showOrder } from "../order/index.ts";\nexport const stock = () => showOrder;\n`,
    [STORE]: `import { stock } from "../../stock/index.ts";\nexport const fileStore = () => stock;\n`,
    "src/notes": null, "src/main.ts": null,
  }));
  assert.ok(found.length > 0, "the cycle was not found");
  for (const edge of found) assert.ok(edge.split(" -> ").every((file) => circle.includes(file)), edge);

  // A folder that was renamed or mistyped must not turn the check off.
  const gone = cruise(product(t, loaders("src/order", "src/gone")));
  assert.notEqual(gone.status, 0, "a folder that does not exist was accepted");
  assert.match(gone.all, /src\/gone/);

  // dependency-cruiser exits 0 when it has no parser for TypeScript and so analyses nothing.
  // The kit's settings must not let that look like a pass.
  const blind = product(t, { ...files, "node_modules/typescript": null, "node_modules/@swc": null });
  assert.notEqual(cruise(blind, "--preserve-symlinks", "--preserve-symlinks-main").status, 0, "nothing was analysed");
});
