import assert from "node:assert/strict";
import { test } from "node:test";
import { assertClean } from "./run.ts";

test("assertClean requires a successful exit even when no violation is printed", () => {
  const clean = { status: 0, lines: ['{"rules":1,"violations":0}'], stderr: "" };
  assertClean(clean);
  assert.throws(() => assertClean({ status: 2, lines: [], stderr: "cannot evaluate" }), assert.AssertionError);
  assert.throws(() => assertClean({ ...clean, status: 2 }), assert.AssertionError);
});

test("assertClean requires only a zero-violation summary even on exit 0", () => {
  const run = (lines: string[]) => assertClean({ status: 0, lines, stderr: "" });
  assert.throws(() => run([]), assert.AssertionError);
  assert.throws(() => run(['{"rules":1,"violations":1}']), assert.AssertionError);
  assert.throws(() => run(['{"verdict":"violation"}', '{"rules":1,"violations":0}']), assert.AssertionError);
});
