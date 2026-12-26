// REQ-cq0q: in a module with a domain/ folder, a function in app or adapters may branch once (complexity 2).
import assert from "node:assert/strict";
import { test } from "node:test";
import { lintErrors, product } from "./product.ts";

const RULE = "eslint(complexity)";
const twice = "(n: number): string { if (n > 2) return \"many\"; return n > 1 ? \"two\" : \"one\"; }\n";

test("a function in app or adapters with complexity 3 is rejected", (t) => {
  // The sample has a function of complexity 2 in app, one of 4 in domain, and one of 3 in notes/app, which has no domain/.
  assert.deepEqual(lintErrors(product(t)), []);

  const dir = product(t, {
    "src/order/app/x.ts": `export function x${twice}`,
    "src/order/app/pay/x.ts": `export const x = (n?: { a?: number }) => n?.a ?? 1;\n`,
    "src/order/adapters/x.ts": `export class X { x${twice.trim()} }\n`,
    "src/order/domain/x.ts": `export function x${twice}`,
    "src/notes/x.ts": `export function x${twice}`,
    "src/stock/domain/x.ts": `export function x${twice}`,
    "src/stock/app/x.ts": `export function x${twice}`,
  });
  assert.deepEqual(lintErrors(dir), [
    `src/order/adapters/x.ts ${RULE}`,
    `src/order/app/pay/x.ts ${RULE}`,
    `src/order/app/x.ts ${RULE}`,
    `src/stock/app/x.ts ${RULE}`,
  ]);
});
