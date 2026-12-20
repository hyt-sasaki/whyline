import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

const checker = join(import.meta.dirname, "check-tool-strings.ts");
const registry = "config/tool-strings.json";
const exceptions = "config/tool-string-exceptions.json";
const file = "src/tools/test.ts";
const line = "delete env.NODE_TEST_CONTEXT;";

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "whyline-strings-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ["src/kernel", "src/tools", "acceptance/nested", "config", "dev"]) {
    mkdirSync(join(cwd, dir), { recursive: true });
  }
  const write = (path: string, text: string) => writeFileSync(join(cwd, path), text);
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  function commit() {
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "base");
    return git("rev-parse", "HEAD");
  }
  function run(base?: string) {
    const event = join(cwd, "event.json");
    if (base) writeFileSync(event, JSON.stringify({ pull_request: { base: { sha: base } } }));
    const result = spawnSync(process.execPath, [checker], {
      cwd, encoding: "utf8", timeout: 10_000,
      env: { ...process.env, GITHUB_EVENT_NAME: base ? "pull_request" : "test", GITHUB_EVENT_PATH: event },
    });
    assert.ifError(result.error);
    return result;
  }
  git("init", "-q", "-b", "main");
  copyFileSync(join(import.meta.dirname, "..", registry), join(cwd, registry));
  write(file, line);
  write(exceptions, JSON.stringify({ [file]: line }));
  return { cwd, write, commit, run, dropList: () => rmSync(join(cwd, exceptions)) };
}

test("許可したファイル以外では Node の名前を行ごとに指し、似た名前と対象外の場所は数えない", (t) => {
  const { write, commit, run } = fixture(t);
  commit();
  const names = ["PERM0002", "DEP0005", "ERR_INVALID_ARG_TYPE", "ExperimentalWarning", "SecurityWarning",
    "DeprecationWarning", "--disable-warning=PERM0010", "--no-warnings", "NODE_OPTIONS", "NODE_NO_WARNINGS",
    "NODE_TEST_CONTEXT", "process.emitWarning()"];
  write("src/kernel/permissions.ts", names.join("\n"));
  write("dev/example.ts", names.join("\n"));
  write("src/main.ts", "SecurityWarnings DEP12345 ERR_ OTHER_NODE_OPTIONS --no-warnings-yet emitWarnings");
  assert.equal(run().status, 0);
  write("acceptance/nested/test.ts", names.join("\r\n"));
  write("src/kernel/permissions.ts.bak", "--disable-warning=PERM0002");
  const result = run();
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim().split("\n").length, names.length + 1);
  assert.match(result.stderr, /acceptance\/nested\/test.ts:12: emitWarning/);
  assert.match(result.stderr, /permissions.ts.bak:1: --disable-warning・PERM0002: Node.*src\/kernel\/permissions.ts.*移し/);
});

test("ファイルとディレクトリのシンボリックリンクをたどらず、相対パスと直し方を示す", (t) => {
  const { cwd, write, commit, run } = fixture(t);
  commit();
  write("dev/example.ts", "NODE_OPTIONS");
  symlinkSync("../dev/example.ts", join(cwd, "src/link.ts"), "file");
  symlinkSync("../../dev", join(cwd, "acceptance/nested/link"), "dir");
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^src\/link\.ts: シンボリックリンク.*置き換えてください/m);
  assert.match(result.stderr, /^acceptance\/nested\/link: シンボリックリンク.*置き換えてください/m);
  assert.doesNotMatch(result.stderr, /NODE_OPTIONS|example\.ts/);
});

test("道具を1行足すと、その道具にだけディレクトリを許可できる", (t) => {
  const { write, commit, run } = fixture(t);
  commit();
  const rules = JSON.parse(readFileSync(join(import.meta.dirname, "..", registry), "utf8"));
  write(registry, JSON.stringify({ ...rules, git: { allow: ["src/tools/"], match: "GIT_DIR" } }));
  write("src/tools/new.ts", "GIT_DIR");
  write("src/kernel/permissions.ts", "GIT_DIR");
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /src\/kernel\/permissions.ts:1: GIT_DIR: git/);
  assert.doesNotMatch(result.stderr, /new.ts/);
});

test("導入時も基点にない行を例外にできず、既存の例外は同じ行に1度だけ使える", (t) => {
  const { write, commit, run, dropList } = fixture(t);
  dropList();
  commit();
  write(exceptions, JSON.stringify({ [file]: line }));
  assert.equal(run().status, 0);
  const prior = "env.NODE_OPTIONS = '';";
  write(file, prior);
  write(exceptions, JSON.stringify({ [file]: prior }));
  const changed = run();
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /例外を追加・変更できません/);
  write(exceptions, JSON.stringify({ [file]: line }));
  write(file, line + "\n" + line);
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /src\/tools\/test.ts:2: NODE_TEST_CONTEXT/);
  assert.doesNotMatch(result.stderr, /test.ts:1:/);
  write(file, "");
  assert.match(run().stderr, /例外が不要/);
  write(exceptions, "{}");
  assert.equal(run().status, 0);
});

test("例外の入れ替え・復活を拒み、PR ではローカルの main でなくイベントの基点を使う", (t) => {
  const { write, commit, run } = fixture(t);
  const base = commit();
  const next = "delete env.NODE_OPTIONS;";
  write(file, next);
  write(exceptions, JSON.stringify({ [file]: next }));
  assert.match(run().stderr, /追加・変更できません/);
  write(file, "");
  write(exceptions, "{}");
  const removed = commit();
  write(file, line);
  write(exceptions, JSON.stringify({ [file]: line }));
  assert.equal(run(base).status, 0);
  assert.equal(run(removed).status, 1);
  assert.equal(run().status, 1);
  assert.equal(run("not-a-sha").status, 2);
});
