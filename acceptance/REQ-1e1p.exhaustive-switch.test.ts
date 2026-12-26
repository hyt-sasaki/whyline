// REQ-1e1p: a switch over a discriminated union has to list every member, in every module.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lintErrors, product, typeCheck } from "./product.ts";

const RULE = "typescript(switch-exhaustiveness-check)";

test("a switch that leaves out a member of a discriminated union is rejected", (t) => {
  const sample = product(t);
  assert.deepEqual(lintErrors(sample), []);
  const types = typeCheck(sample);
  assert.equal(types.status, 0, types.all);

  // Adding a state is how this goes wrong in practice: the switch in another file was complete until then.
  const dir = product(t, {
    "src/order/domain/state.ts": `export type State = { kind: "open" } | { kind: "closed"; at: string } | { kind: "lost" };\n`,
    "src/order/domain/x.ts": `import type { State } from "./state.ts";
export function x(s: State): void { switch (s.kind) { case "open": console.log(1); break; case "closed": console.log(s.at); break; } }\n`,
    // A default hides the member that was added.
    "src/order/app/x.ts": `import type { State } from "../domain/state.ts";
export function x(s: State): string { switch (s.kind) { case "open": return "o"; default: return "other"; } }\n`,
    "src/notes/x.ts": `type State = { kind: "a" } | { kind: "b" };
export function x(s: State): void { switch (s.kind) { case "a": console.log(1); break; } }\n`,
    "src/notes/ok.ts": `type State = { kind: "a" } | { kind: "b" };
export function x(s: State): number { switch (s.kind) { case "a": return 1; case "b": return 2; } }\n`,
  });
  assert.deepEqual(lintErrors(dir), [`src/notes/x.ts ${RULE}`, `src/order/app/x.ts ${RULE}`, `src/order/domain/x.ts ${RULE}`]);

  // Reading a field that only another member has is a type error, so the kit's compiler settings have to be strict.
  const loose = typeCheck(product(t, { "src/order/domain/x.ts": `import type { Order } from "./order.ts";
export const x = (order: Order): string => order.paidAt;
export const y = (order?: Order): string => order.state;\n` }));
  assert.match(loose.all, /order\/domain\/x\.ts\(2,.*TS2339/);
  assert.match(loose.all, /order\/domain\/x\.ts\(3,.*TS18048/);
});
