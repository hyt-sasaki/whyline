import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempDisposableSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { check, passed } from "./check-once.ts";
import { git } from "./external/git.ts";

test("検査を省くのは、同じコミットと比較元で、変更がなく、検査が通ったあとだけ", (t) => {
  using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-check-once-"));
  delete process.env.CHECK_BASE;
  const repo = join(temp.path, "repo");
  mkdirSync(repo);
  const commit = (message: string) => git(repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qam", message);
  const edit = (text: string) => writeFileSync(join(repo, "a"), text);
  const pass = (during = () => {}) => check(repo, () => { during(); return 0; });

  git(repo, "init", "-qb", "main");
  writeFileSync(join(repo, ".gitignore"), "/.cache/\n");
  edit("0");
  git(repo, "add", ".");
  commit("0");
  const base = git(repo, "rev-parse", "HEAD");
  edit("1");
  commit("1");
  git(repo, "update-ref", "refs/remotes/origin/main", base);

  // mise の代わりに、渡された引数を記録して決めた終了コードで終わる。
  const stub = join(temp.path, "mise");
  const calls = join(temp.path, "calls");
  const run = (status: number, ...args: string[]) => {
    writeFileSync(stub, `#!/bin/sh\necho "$*" >> ${calls}\nexit ${status}\n`);
    chmodSync(stub, 0o755);
    return spawnSync(process.execPath, [join(import.meta.dirname, "check-once.ts"), ...args], {
      cwd: repo, encoding: "utf8", env: { ...process.env, PATH: temp.path + delimiter + process.env.PATH },
    }).status;
  };
  assert.equal(run(3), 3);
  assert.equal(passed(repo), false, "検査が落ちた");

  assert.equal(pass(), 0);
  assert.equal(run(3, "--passed"), 0, "同じコミットの検査が通った");
  assert.equal(readFileSync(calls, "utf8"), "run all-checks\n");

  check(repo, () => 1);
  assert.equal(passed(repo), false, "通ったあとにやり直して、検査が落ちた");
  pass();

  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  assert.equal(passed(repo), false, "比較元のコミットが変わった");
  git(repo, "update-ref", "refs/remotes/origin/main", base);

  writeFileSync(join(repo, "new"), "");
  assert.equal(passed(repo), false, "追跡していないファイルがある");
  rmSync(join(repo, "new"));

  edit("2");
  const { mock } = t.mock.method(console, "error", () => {});
  pass();
  assert.match(String(mock.calls[0]?.arguments[0]), /先にコミットしてください/);
  assert.equal(passed(repo), false, "コミットしていない変更がある");
  commit("2");
  assert.equal(passed(repo), false, "検査のあとでコミットした");

  pass(() => edit("3"));
  git(repo, "restore", "a");
  assert.equal(passed(repo), false, "検査の途中でファイルが変わった");
  assert.equal(mock.callCount(), 1);
});
