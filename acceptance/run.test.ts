import assert from "node:assert/strict";
import { test } from "node:test";
import { assertClean } from "../test-support/run.ts";

test("違反が表示されなくても、終了コードが 0 でなければ assertClean が落ちる", () => {
  const clean = { status: 0, lines: ['{"rules":1,"violations":0}'], stderr: "" };
  assertClean(clean);
  assert.throws(() => assertClean({ status: 2, lines: [], stderr: "cannot evaluate" }), assert.AssertionError);
  assert.throws(() => assertClean({ ...clean, status: 2 }), assert.AssertionError);
});

test("終了コードが 0 でも、違反 0 件の集計だけが出ていなければ assertClean が落ちる", () => {
  const run = (lines: string[]) => assertClean({ status: 0, lines, stderr: "" });
  assert.throws(() => run([]), assert.AssertionError);
  assert.throws(() => run(['{"rules":1,"violations":1}']), assert.AssertionError);
  assert.throws(() => run(['{"verdict":"violation"}', '{"rules":1,"violations":0}']), assert.AssertionError);
});
