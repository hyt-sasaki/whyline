import assert from "node:assert/strict";
import { test } from "node:test";
import { nodePermissions, type ToolMeta } from "../src/kernel/permissions.ts";

const grants = (category: string) => nodePermissions(category as ToolMeta["category"], ["/project", "/kit"])
  .filter((f) => f === "--permission" || f.startsWith("--allow-")).sort();

test("each category gets exactly the permissions SPEC-q7vt lists", () => {
  const readOnly = ["--allow-child-process", "--allow-fs-read=/kit", "--allow-fs-read=/project", "--permission"];
  for (const category of ["guard", "check", "derive", "query"]) assert.deepEqual(grants(category), readOnly, category);
  assert.deepEqual(grants("generate"), [...readOnly, "--allow-fs-write=/project"].sort());
  assert.deepEqual(grants("effect"), ["--permission"]);
  assert.deepEqual(grants("glue"), []);
});
