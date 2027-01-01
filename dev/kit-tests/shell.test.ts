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

test("短いオプションを 1 つの - にまとめて書いても、値をコマンドの名前と読み違えず、中のコマンドと動く場所を読む", () => {
  const here = [
    "exec -la label", "exec -lalabel", "sudo -nu root", "env -iu HOME", "env -uC", "timeout -vk 1 2", "timeout -vs KILL 5",
    "xargs -0n 1", "xargs -rI{}", "nice -5", "mise x -qj 2 --",
  ];
  const parent = ["env -iC ..", "env -iC..", "sudo -nD ..", "mise -qC .. x --"];
  const run = (command: string) => shellInput(command, "/w/a").commands.map(({ argv, cwd }) => [argv.join(" "), cwd]);
  for (const prefix of here) assert.deepEqual(run(`${prefix} git push`), [["git push", "/w/a"]], prefix);
  for (const prefix of parent) assert.deepEqual(run(`${prefix} git push`), [["git push", "/w"]], prefix);
  assert.deepEqual(run("mise x -yc 'git push' -C .."), [["git push", "/w"]]);
});

test("シェルに文字列で渡すスクリプトを、値をつなげて書いても、間にほかのオプションを書いても読み、スクリプトへの引数は読まない", () => {
  const run = (command: string) => shellInput(command, "/w/a").commands.map(({ argv, cwd }) => [argv.join(" "), cwd]);
  const here = [
    "mise x -c'git push'", "mise x -c='git push'", "mise x -yc'git push'", "mise x --command='git push'",
    "bash -c -- 'git push'", "bash -c - 'git push'", "bash -c -e 'git push'", "bash -c -o pipefail 'git push'", "bash -c +e 'git push' name",
    "bash -euo pipefail -c 'git push'", "bash --rcfile x -c 'git push'", "sh -ec 'git push'",
  ];
  const parent = ["mise x -C=.. -c'git push'", "mise x -c'git push' -C ..", "mise -C=.. x -- git push"];
  for (const command of here) assert.deepEqual(run(command), [["git push", "/w/a"]], command);
  for (const command of parent) assert.deepEqual(run(command), [["git push", "/w"]], command);
  for (const command of ["bash script.sh -c 'git push'", "bash -- script.sh -c 'git push'"]) {
    assert.deepEqual(run(command), [[command.replaceAll("'", ""), "/w/a"]], command);
  }
});
