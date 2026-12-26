// REQ-dj2y: from outside a module, only src/<module>/index.ts may be imported. This holds for modules without domain/ too.
import assert from "node:assert/strict";
import { test } from "node:test";
import { badDependencies, cruise, product, type Changes } from "./product.ts";

test("importing the inside of another module is rejected", (t) => {
  assert.deepEqual(badDependencies(product(t)), []);

  const bad: [name: string, changes: Changes, expected: string[]][] = [
    ["another module's app", { "src/notes/x.ts": `import { showOrder } from "../order/app/show-order.ts";\nexport const x = showOrder;\n` },
      ["src/notes/x.ts -> src/order/app/show-order.ts"]],
    ["only for a type", { "src/notes/x.ts": `import type { Order } from "../order/domain/order.ts";\nexport type X = Order;\n` },
      ["src/notes/x.ts -> src/order/domain/order.ts"]],
    ["the inside of a module without domain/", { "src/order/adapters/x.ts": `export { title } from "../../notes/title.ts";\n` },
      ["src/order/adapters/x.ts -> src/notes/title.ts"]],
    ["an index.ts below the entry", { "src/order/app/index.ts": `export { showOrder } from "./show-order.ts";\n`, "src/notes/x.ts": `export { showOrder } from "../order/app/index.ts";\n` },
      ["src/notes/x.ts -> src/order/app/index.ts"]],
    ["from a file directly under src/", { "src/main.ts": `import { title } from "./notes/title.ts";\nconsole.log(title("a"));\n` },
      ["src/main.ts -> src/notes/title.ts"]],
    // "order" is a prefix of "orders": the two are different modules.
    ["a module whose name starts the same", { "src/orders/x.ts": "export const x = 1;\n", "src/order/app/x.ts": `export { x } from "../../orders/x.ts";\n` },
      ["src/order/app/x.ts -> src/orders/x.ts"]],
  ];
  for (const [name, changes, expected] of bad) {
    const dir = product(t, changes);
    assert.deepEqual(badDependencies(dir), expected, name);
  }
  assert.notEqual(cruise(product(t, bad[0][1])).status, 0);
});
