import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { git } from "./external/git.ts";

const script = join(import.meta.dirname, "check-once.ts");

test("検査を省くのは、同じコミットと比較元で、変更がなく、検査が通ったあとだけ", t => {
  const temp = mkdtempSync(join(tmpdir(), "check-once-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const repo = join(temp, "repo");
  mkdirSync(repo);
  // mise の代わりに、渡された引数を記録して MISE_STUB のコマンドを動かす。
  const stub = join(temp, "mise");
  writeFileSync(stub, `#!/bin/sh\necho "$*" >> ${temp}/calls\neval "$MISE_STUB"\n`);
  chmodSync(stub, 0o755);
  const run = (args: string[], stubbed = "") => spawnSync(process.execPath, [script, ...args], {
    cwd: repo, encoding: "utf8", env: { ...process.env, CHECK_BASE: "", PATH: temp + delimiter + process.env.PATH, MISE_STUB: stubbed },
  });
  const skipped = () => run(["--passed"]).status === 0;
  const commit = (message: string) => git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", message);
  const edit = (text: string) => writeFileSync(join(repo, "a"), text);

  git(repo, "init", "-qb", "main");
  writeFileSync(join(repo, ".gitignore"), "/.cache/\n");
  edit("1");
  git(repo, "add", ".");
  commit("1");
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  assert.equal(skipped(), false, "まだ検査していない");

  assert.equal(run([], "exit 3").status, 3);
  assert.equal(skipped(), false, "検査が落ちた");

  assert.equal(run([]).status, 0);
  assert.equal(skipped(), true, "同じコミットの検査が通った");
  assert.equal(readFileSync(join(temp, "calls"), "utf8"), "run all-checks\nrun all-checks\n");

  writeFileSync(join(repo, "new"), "");
  assert.equal(skipped(), false, "追跡していないファイルがある");
  rmSync(join(repo, "new"));

  edit("2");
  assert.match(run([]).stderr, /先にコミットしてください/);
  assert.equal(skipped(), false, "コミットしていない変更がある");
  git(repo, "add", ".");
  commit("2");
  assert.equal(skipped(), false, "検査のあとでコミットした");

  run([], "echo 3 > a");
  git(repo, "restore", "a");
  assert.equal(skipped(), false, "検査の途中でファイルが変わった");

  run([]);
  assert.equal(skipped(), true);
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  assert.equal(skipped(), false, "比較元のコミットが変わった");
});
