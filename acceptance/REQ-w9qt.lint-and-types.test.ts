// REQ-w9qt: the 3-layer sample for lint and types. Lint applies to the folders the product names, and to nothing else.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lint, lintErrors, loaders, product, typeCheck, type Changes } from "./product.ts";

const COMPLEXITY = "eslint(complexity)";
const SWITCH = "typescript(switch-exhaustiveness-check)";
const twice = `(n: number): string { if (n > 2) return "many"; return n > 1 ? "two" : "one"; }\n`;
const halfSwitch = `type State = { kind: "a" } | { kind: "b" };
export function x(s: State): void { switch (s.kind) { case "a": console.log(1); break; } }\n`;

test("too many branches and unfinished switches are rejected in the folders the product names", (t) => {
  // The sample has a function of complexity 2 in app and one of 4 in domain.
  const sample = product(t);
  assert.deepEqual(lintErrors(sample), []);
  const types = typeCheck(sample);
  assert.equal(types.status, 0, types.all);

  const files: Changes = {
    "src/order/app/x.ts": `export function x${twice}`,
    "src/order/app/pay/x.ts": `export const x = (n?: { a?: number }) => n?.a ?? 1;\n`,
    "src/order/adapters/x.ts": `export class X { x${twice.trim()} }\n`,
    "src/order/domain/x.ts": `export function x${twice}`,
    "src/order/domain/half.ts": halfSwitch,
    // A default hides a member that is added later.
    "src/order/app/default.ts": `type State = { kind: "a" } | { kind: "b" };
export function x(s: State): string { switch (s.kind) { case "a": return "a"; default: return "other"; } }\n`,
    // Not named by the product, with the same folder names.
    "src/stock/app/x.ts": `export function x${twice}`,
    "src/stock/domain/half.ts": halfSwitch,
    "src/orders/app/x.ts": `export function x${twice}`,
    "src/notes/half.ts": halfSwitch,
  };
  const order = [
    `src/order/adapters/x.ts ${COMPLEXITY}`,
    `src/order/app/default.ts ${SWITCH}`,
    `src/order/app/pay/x.ts ${COMPLEXITY}`,
    `src/order/app/x.ts ${COMPLEXITY}`,
    `src/order/domain/half.ts ${SWITCH}`,
  ];
  assert.deepEqual(lintErrors(product(t, files)), order);
  assert.deepEqual(lintErrors(product(t, { ...files, ...loaders("src/order", "src/stock") })),
    [...order, `src/stock/app/x.ts ${COMPLEXITY}`, `src/stock/domain/half.ts ${SWITCH}`]);

  // A product keeps its own rules next to the sample's, and a comment in the code does not turn the sample off.
  const own = `import layers from "@whyline/kit/config/layers/oxlint.mjs";\n
export default { extends: [layers(["src/order"])], rules: { "no-debugger": "error" } };\n`;
  const paused = "export function own() { debugger; }\n";
  assert.deepEqual(lintErrors(product(t, { "oxlint.config.ts": own, "src/notes/own.ts": paused, "src/order/domain/own.ts": paused,
    "src/order/app/hidden.ts": `/* eslint-disable complexity */\nexport function x${twice}` })), [
    "src/notes/own.ts eslint(no-debugger)", `src/order/app/hidden.ts ${COMPLEXITY}`, "src/order/domain/own.ts eslint(no-debugger)",
  ]);

  // A folder that was renamed or mistyped must not turn the check off.
  const gone = lint(product(t, loaders("src/order", "src/gone")));
  assert.notEqual(gone.status, 0, "a folder that does not exist was accepted");
  assert.match(gone.all, /src\/gone/);

  // Reading a field that only another member has is a type error, so the kit's compiler settings have to be strict.
  const loose = typeCheck(product(t, { "src/order/domain/x.ts": `import type { Order } from "./order.ts";
export const x = (order: Order): string => order.paidAt;
export const y = (order?: Order): string => order.state;\n` }));
  assert.match(loose.all, /order\/domain\/x\.ts\(2,.*TS2339/);
  assert.match(loose.all, /order\/domain\/x\.ts\(3,.*TS18048/);
});
