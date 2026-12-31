import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

const src = join(import.meta.dirname, "../../src");
const cli = join(src, "main.ts");

function directory(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "whyline-cli-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

function run(cwd: string, ...args: string[]) {
  const { error, status, stdout, stderr } = spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 30_000 });
  assert.ifError(error);
  return { status, stdout, stderr };
}

test("each tool reports the same usage error directly and through a symlink", (t) => {
  const cwd = directory(t);
  for (const [name, arg] of [
    ["init", "extra"], ["query", "impact"], ["check", "--base"], ["test", "extra"], ["route", "--base"],
  ]) {
    const tool = join(src, "tools", name + ".ts");
    const link = join(cwd, name);
    symlinkSync(tool, link);
    const direct = run(cwd, tool, arg);
    assert.equal(direct.status, 2, name);
    assert.equal(direct.stdout, "", name);
    assert.ok(direct.stderr.startsWith(`cannot evaluate: Usage: whyline ${name}`), direct.stderr);
    assert.deepEqual(run(cwd, link, arg), direct, name);
  }
});

test("the CLI prefixes usage and init failures but keeps the guard hook name", (t) => {
  const cwd = directory(t);
  const link = join(cwd, "whyline");
  symlinkSync(cli, link);
  const usage = run(cwd, cli);
  assert.equal(usage.status, 2);
  assert.equal(usage.stdout, "");
  assert.match(usage.stderr, /^cannot evaluate: Usage: whyline /);
  assert.deepEqual(run(cwd, link, "unknown"), usage);
  writeFileSync(join(cwd, "ledger"), "");
  assert.deepEqual(run(cwd, cli, "init"), {
    status: 2, stdout: "", stderr: "cannot evaluate: ディレクトリではありません: ledger\n",
  });
  assert.deepEqual(run(cwd, cli, "guard", "extra"), {
    status: 1, stdout: "", stderr: "whyline guard: Usage: whyline guard\n",
  });
});

test("importing main with init in argv leaves the caller and directory alone", (t) => {
  const cwd = directory(t);
  const result = run(cwd, "--input-type=module", "-e", "process.exitCode = 7; await import(process.argv[1]);", cli, "init");
  assert.deepEqual(result, { status: 7, stdout: "", stderr: "" });
  assert.deepEqual(readdirSync(cwd), []);
});
