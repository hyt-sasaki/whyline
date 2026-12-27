import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");

test("rules/policy/ の推奨の決まりは、止めるコマンドだけを拒否する", () => {
  const { status, stdout, stderr } = spawnSync("opa", ["test", "rules/policy", "fixtures/policy"], { cwd: root, encoding: "utf8", timeout: 60_000 });
  assert.equal(status, 0, stdout + stderr);
});
