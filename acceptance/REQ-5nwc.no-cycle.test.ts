// REQ-5nwc: files under src/ do not import each other in a circle, inside a module or between modules.
import assert from "node:assert/strict";
import { test } from "node:test";
import { badDependencies, cruise, product, type Changes } from "./product.ts";

test("a circular dependency is rejected", (t) => {
  assert.deepEqual(badDependencies(product(t)), []);

  // dependency-cruiser names one of the imports in the circle, not a fixed one.
  const bad: [name: string, changes: Changes, circle: string[]][] = [
    // Each import on its own is allowed: both go through the public entry.
    ["between modules", {
      "src/stock/index.ts": `import { showOrder } from "../order/index.ts";\nexport const stock = () => showOrder;\n`,
      "src/order/adapters/file-store.ts": `import { stock } from "../../stock/index.ts";\nexport const fileStore = () => stock;\n`,
      "src/notes": null, "src/main.ts": null,
    }, ["src/order/adapters/file-store.ts", "src/order/index.ts", "src/stock/index.ts"]],
    ["inside a module without domain/", {
      "src/notes/a.ts": `import { b } from "./b.ts";\nexport const a = () => b;\n`,
      "src/notes/b.ts": `import { a } from "./a.ts";\nexport const b = () => a;\n`,
    }, ["src/notes/a.ts", "src/notes/b.ts"]],
  ];
  for (const [name, changes, circle] of bad) {
    const dir = product(t, changes);
    const found = badDependencies(dir);
    assert.ok(found.length > 0, name);
    for (const edge of found) assert.ok(edge.split(" -> ").every((file) => circle.includes(file)), `${name}: ${edge}`);
  }
  assert.notEqual(cruise(product(t, bad[0][1])).status, 0);
});
