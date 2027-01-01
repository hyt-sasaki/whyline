import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { test, type TestContext } from "node:test";
import { commit } from "../../test-support/commit.ts";
import { GOAL, GROUP, REQ, check, ledger, makeRepo } from "../../test-support/run.ts";
import { git } from "../../src/external/git.ts";
import { changedDefinition, reviewChanges } from "../../src/kernel/changes.ts";
import { committedChanges } from "../../src/kernel/paths.ts";

function project(t: TestContext, files: Record<string, string>) {
  const original = process.cwd();
  const dir = makeRepo({
    "ledger/project.cue": ledger(GOAL, REQ, GROUP, 'kinds: "data/": "product"'),
    "ledger/paths.cue": ledger('paths: {"ledger/": "contract", "data/": "free", "acceptance/": "free"}'),
    ...files,
  });
  process.chdir(dir);
  t.after(() => {
    process.chdir(original);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  return dir;
}

test("route batches only tracked regular inputs, preserving paths, raw bytes and both snapshots", (t) => {
  const old = "acceptance/old.test.ts";
  const dir = project(t, {
    [old]: '"data/old";', "package.json": "", "data/module.js": "", "data/old": "",
    "acceptance/helper.ts": "(", "other.test.ts": "(",
  });
  const fork = git("rev-parse", "HEAD").trim();
  const path = "acceptance/-空 白\t:\n.test.ts";
  const bytes = Buffer.concat([Buffer.from("/* 日本語\n"), Buffer.from([0, 255]), Buffer.from('*/\nimport "../data/module";')]);
  writeFileSync(path, bytes, { mode: 0o755 });
  mkdirSync(".claude");
  symlinkSync("(", ".claude/settings.json");
  symlinkSync("(", "acceptance/link.test.ts");
  commit(dir, {
    [old]: "", "acceptance/sub.test.ts": { commit: fork },
    "package.json": '{"scripts":{"check":"node data/script.ts"}}',
    "data/module.js": "changed", "data/old": "changed", "data/script.ts": "", "data/free": "",
  });
  writeFileSync(path, "(");
  writeFileSync("acceptance/untracked.test.ts", '"data/free";');
  writeFileSync("data/module", "untracked shadow");

  const spawn = t.mock.method(childProcess, "spawnSync");
  const exec = t.mock.method(childProcess, "execFileSync");
  const read = t.mock.method(git, "readBlobs");
  syncBuiltinESMExports();
  const diff = reviewChanges("origin/main")!;
  assert.deepEqual(diff.paths.filter(row => row.path.startsWith("data/")), [
    { path: "data/free", classes: ["free", "free"] },
    { path: "data/module.js", classes: ["check", "check"] },
    { path: "data/old", classes: ["check", "check"] },
    { path: "data/script.ts", classes: ["check", "check"] },
  ]);
  assert.deepEqual(diff.kinds, ["product", "development"]);
  assert.ok(diff.gitlinks.has("acceptance/sub.test.ts"));
  assert.deepEqual(read.mock.calls[1].result?.get(path), bytes);
  assert.deepEqual(read.mock.calls[1].result?.get(old), Buffer.alloc(0));
  const batches = spawn.mock.calls.filter(call => call.arguments[0] === "git");
  assert.deepEqual(batches.map(({ arguments: [, args, options] }) => [args, options?.input]), [
    [["cat-file", "--batch"], git("rev-parse", fork + ":" + old, fork + ":package.json")],
    [["cat-file", "--batch"], git("rev-parse", "HEAD:" + path, "HEAD:" + old, "HEAD:package.json")],
  ]);
  assert.ok(!exec.mock.calls.some(({ arguments: [cmd, args] }) => cmd === "git" && args?.[0] === "show"));
  assert.equal(git("worktree", "list", "--porcelain").match(/^worktree /gm)?.length, 1);
});

test("missing, mismatched or incomplete batch results cannot silently remove a check", (t) => {
  const dir = project(t, { "mise.toml": "", "package.json": "{}" });
  commit(dir, { "data/one": "1" });
  const changes = committedChanges("origin/main");
  const first = git("rev-parse", "HEAD:mise.toml").trim() + " blob 0\n\n";
  const id = git("rev-parse", "HEAD:package.json").trim();
  const scan = () => changedDefinition(["ledger/paths.cue"], changes);
  const valid = id + " blob 2\n{}\n";
  const response = { stdout: Buffer.alloc(0), status: 0, stderr: Buffer.alloc(0) };
  t.mock.method(childProcess, "spawnSync", () => response);
  syncBuiltinESMExports();
  for (const text of [
    "", id + " missing\n", id + " tree 2\n{}\n", "1".repeat(id.length) + " blob 2\n{}\n",
    id + " blob 2", id + " blob 2x\n{}\n", id + " blob 3\n{}\n", valid.slice(0, -1), valid.slice(0, -1) + "\0",
  ]) {
    response.stdout = Buffer.from(first + text);
    assert.throws(scan, new RegExp(changes.fork + ":package\\.json"), JSON.stringify(text));
  }
  response.stdout = Buffer.from(first + valid + valid);
  assert.throws(scan, /git cat-file --batch/);
  response.stdout = Buffer.from(first + valid);
  response.status = 1;
  response.stderr = Buffer.from("failed to read blob");
  assert.throws(scan, /failed to read blob/);
});

test("only a batch overflow can be retried, and each file must still fit", (t) => {
  const a = "a".repeat(64), b = "b".repeat(64);
  const overflow = Object.assign(new Error("too large"), { code: "ENOBUFS" });
  const broken = Object.assign(new Error("cannot start git"), { code: "ENOENT" });
  const calls: string[] = [];
  const spawn = t.mock.method(childProcess, "spawnSync", (_cmd: string, _args: string[], { input }: { input: string }) => {
    calls.push(input);
    if (input.startsWith("c")) return { error: broken };
    if (input === a + "\n" || input === b + "\n") {
      return { status: 0, stdout: Buffer.from(input.trim() + " blob 1\n" + input[0] + "\n") };
    }
    return { error: overflow };
  });
  syncBuiltinESMExports();
  t.after(() => { spawn.mock.restore(); syncBuiltinESMExports(); });
  assert.equal(git.readBlobs("HEAD", []).size, 0);
  assert.throws(() => git.readBlobs("HEAD", [["x", a + "\n" + b]]), /git ls-tree/);
  assert.deepEqual(calls, []);
  const result = git.readBlobs("HEAD", [["x", a], ["y", b]]);
  assert.deepEqual(calls, [a + "\n" + b + "\n", a + "\n", b + "\n"]);
  assert.deepEqual([...result], [["x", Buffer.from("a")], ["y", Buffer.from("b")]]);
  assert.throws(() => git.readBlobs("HEAD", [["x", "d".repeat(64)]]), overflow);
  assert.throws(() => git.readBlobs("HEAD", [["x", "c".repeat(64)], ["y", b]]), { message: /^git が見つかりません/, cause: broken });
  assert.equal(calls.length, 5);
});

test("an empty tracked hook setting still fails with the correct version and path", (t) => {
  const dir = project(t, {});
  const path = ".codex/hooks.json";
  commit(dir, { [path]: "" });
  const run = check(dir);
  assert.equal(run.status, 2, run.stderr);
  assert.deepEqual(run.lines, []);
  assert.match(run.stderr, /^cannot evaluate: HEAD:\.codex\/hooks\.json Unexpected end of JSON input/);
  const fork = git("rev-parse", "HEAD").trim();
  commit(dir, { [path]: "{}" });
  assert.throws(() => reviewChanges(fork), new RegExp(`^Error: ${RegExp.escape(`${fork}:${path} Unexpected end of JSON input\n次にすること：${path} の`)}`));
});
