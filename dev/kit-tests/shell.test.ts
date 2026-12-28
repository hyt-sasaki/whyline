import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, realpathSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { shellInput } from "../../src/external/shell.ts";

test("同じ外のフォルダーを指す引数が増えても readlink の起動回数は増えない", (t) => {
  using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-shell-"));
  const root = realpathSync(temp.path);
  const repo = join(root, "repo");
  const outside = join(root, "other", "shared");
  mkdirSync(repo);
  mkdirSync(outside, { recursive: true });

  const original = process.cwd();
  const spawn = t.mock.method(childProcess, "spawnSync");
  syncBuiltinESMExports();
  function count(n: number) {
    const paths = Array.from({ length: n }, (_, i) => join(outside, `file${i}`));
    spawn.mock.resetCalls();
    const input = shellInput("echo " + paths.map(path => JSON.stringify(path)).join(" "), repo);
    assert.deepEqual(input.problems, []);
    assert.deepEqual(input.commands[0].outside, paths);
    return spawn.mock.calls.filter(call => call.arguments[0] === "readlink").length;
  }
  try {
    process.chdir(repo);
    const few = count(2);
    assert.ok(few > 0);
    assert.equal(count(200), few);
  } finally {
    process.chdir(original);
    spawn.mock.restore();
    syncBuiltinESMExports();
  }
});
