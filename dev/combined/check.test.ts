import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { gitOutput } from "../external/git.ts";
import { copyEnvironment } from "../external/mise.ts";
import { repo } from "../github/api.ts";

const root = join(import.meta.dirname, "../..");

test("プロキシの認証情報があるときは、値を表示せず実行前に止める", () => {
  const saved = process.env.HTTPS_PROXY;
  try {
    process.env.HTTPS_PROXY = "https://user:dummy@example.invalid";
    assert.throws(() => copyEnvironment(tmpdir()), (e: Error) =>
      e.message.includes("HTTPS_PROXY") && !e.message.includes("dummy"));
  } finally {
    if (saved === undefined) delete process.env.HTTPS_PROXY;
    else process.env.HTTPS_PROXY = saved;
  }
});

// 実際のタスク、Git と mise を通す。GitHub には手元の 2 つのコミットを指す応答だけを用意する。
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-merge-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let cwd = join(dir, "repo");
  const home = join(dir, "home");
  mkdirSync(cwd);
  mkdirSync(home);
  const git = (...args: string[]) => gitOutput(["-c", "user.name=test", "-c", "user.email=test@example.invalid",
    "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, stdio: "pipe" }).trim();
  git("init", "-q", "--template=", "-b", "main");
  writeFileSync(join(cwd, "mise.toml"), `
[tasks.setup]
run = "node test.mjs setup"
[tasks.ready]
run = "mkdir ready"
[tasks.check]
depends = ["ready"]
run = "node test.mjs check"
`);
  const attempts = join(dir, "attempts");
  writeFileSync(join(cwd, "test.mjs"), `
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
for (const key of ["GH_TOKEN", "GITHUB_TOKEN", "SSH_AUTH_SOCK", "NPM_TOKEN", "OTHER_SECRET"]) {
  assert.equal(process.env[key], undefined);
}
assert.equal(existsSync(process.env.HOME + "/private"), false);
assert.equal(execFileSync("git", ["remote"], { encoding: "utf8" }), "");
assert.equal(existsSync(".git/objects/info/alternates"), false);
const [base, head] = execFileSync("git", ["rev-parse", "refs/remotes/origin/main", "HEAD"], { encoding: "utf8" }).trim().split("\\n");
assert.equal(base, head);
const setup = process.argv[2] === "setup";
assert.equal(existsSync("prepared"), !setup);
const pair = !setup && existsSync("left") && existsSync("right");
if (!setup) appendFileSync(${JSON.stringify(attempts)}, JSON.stringify([process.cwd(), existsSync("ready")]) + "\\n");
writeFileSync(setup ? "prepared" : pair && existsSync("checked") ? "retried" : "checked", "", { flag: "wx" });
if (setup ? existsSync("bad-setup") : pair) process.exitCode = 1;
`);
  git("add", "mise.toml", "test.mjs");
  git("commit", "-qm", "main");
  const main = git("rev-parse", "HEAD");
  function head(file: string, text: string, base = main) {
    git("switch", "--detach", "-q", base);
    writeFileSync(join(cwd, file), text);
    git("add", file);
    git("commit", "-qm", text);
    return git("rev-parse", "HEAD");
  }
  function run(first: string, second: string, { missingParent, file }: { missingParent?: string; file?: boolean } = {}) {
    git("switch", "-q", "main");
    if (missingParent) {
      const full = cwd;
      git("branch", "first", first);
      git("branch", "second", second);
      git("clone", "-q", "--no-local", "--depth=1", "--no-single-branch", "--template=", full, join(dir, "shallow"));
      cwd = join(dir, "shallow");
      assert.equal(git("rev-parse", "--is-shallow-repository"), "true");
      git("rev-list", "--no-walk", main, first, second);
      assert.throws(() => git("cat-file", "-e", missingParent));
      // GitHub に向けた取得だけを完全な手元の履歴に振り替え、通信は許さない。
      writeFileSync(join(cwd, "git"), `#!/usr/bin/env node
const { delimiter, dirname } = require("node:path");
process.env.PATH = process.env.PATH.split(delimiter).filter(p => p !== dirname(process.argv[1])).join(delimiter);
process.env.GIT_ALLOW_PROTOCOL = "file";
const redirect = "url." + ${JSON.stringify(full)} + ".insteadOf=https://github.com/${repo}.git";
const args = ["-c", redirect, ...process.argv.slice(2)];
process.exitCode = require("node:child_process").spawnSync("git", args, { stdio: "inherit" }).status ?? 1;
`, { mode: 0o755 });
    }
    const task = readFileSync(join(root, "mise.toml"), "utf8").match(/\[tasks\.combined\][^]*?\n\n/)![0];
    writeFileSync(join(cwd, "mise.toml"), task);
    symlinkSync(join(root, "dev"), join(cwd, "dev"), "dir");
    writeFileSync(join(home, "private"), "呼び出し元の設定");
    const args = ["run", "combined"];
    if (file) {
      writeFileSync(join(cwd, "prs.json"), JSON.stringify({ main, pulls: [
        { number: 101, head: first, before: [] }, { number: 102, head: second, before: [] },
      ] }));
      args.push("prs.json");
    }
    writeFileSync(join(cwd, "gh"), file ? "#!/bin/sh\ntouch github-called\nexit 1\n" : `#!/usr/bin/env node
const { fixture } = require(${JSON.stringify(join(root, "dev/dashboard/fixture.ts"))});
const f = fixture();
const ids = ["${first}", "${second}"];
const [cmd, host, domain, flag, method, endpoint] = process.argv.slice(2);
const path = endpoint.replace("repos/${repo}/", "");
const body = method === "POST" ? JSON.parse(require("node:fs").readFileSync(0, "utf8")) : undefined;
for (const [i, sha] of ids.entries()) {
  const pr = f.pulls[i];
  const state = f.evidence.get(pr.number);
  pr.head = { repo: { full_name: "${repo}" }, sha };
  state.node.statusCheckRollup.state = "SUCCESS";
  state.node.headRefOid = state.node.statusCheckRollup.commit.oid = state.commits[0].sha = state.reviews[0].commit_id = sha;
  for (const a of state.artifacts) a.commit_oid = sha;
}
const ref = { ref: "refs/heads/main", object: { type: "commit", sha: "${main}" } };
console.log(JSON.stringify(path === "git/ref/heads/main" ? ref : f.api(method, path, body)));
`, { mode: 0o755 });
    const before = git("status", "--porcelain");
    const refs = git("show-ref");
    const remotes = git("remote", "-v");
    const output = spawnSync("mise", args, { cwd, encoding: "utf8", timeout: 60_000, env: {
      PATH: [cwd, process.env.PATH].join(delimiter), HOME: home, TMPDIR: dir, MISE_TRUSTED_CONFIG_PATHS: cwd,
      GH_TOKEN: "dummy", GITHUB_TOKEN: "dummy", SSH_AUTH_SOCK: "dummy", NPM_TOKEN: "dummy", OTHER_SECRET: "dummy",
    } });
    assert.equal(git("status", "--porcelain"), before);
    assert.equal(git("show-ref"), refs);
    assert.equal(git("remote", "-v"), remotes);
    assert.equal(git("rev-parse", "HEAD"), main);
    assert.ok(!readdirSync(dir).some(file => file.startsWith("whyline-")));
    return output;
  }
  return { head, run, attempts };
}

test("2 本の head の親子関係を補い、秘密を渡さずに 1 回だけ検査する", t => {
  const { head, run } = fixture(t);
  const parent = head("first", "parent");
  const output = run(head("second", "child", parent), parent);
  assert.equal(output.status, 0, output.stderr);
  const result = JSON.parse(output.stdout);
  assert.equal(result.status, "passed");
  assert.deepEqual(result.ordered[1].before, [102]);
  assert.deepEqual(result.trials.map((r: { pulls: number[] }) => r.pulls), [[102, 101]]);
  assert.ok(!("task" in result.trials[0]));
  assert.ok(!("unstable" in result.trials[0]));
});

test("ファイル指定で 2 件が初回だけ落ちても、準備と通った検査は繰り返さず、両方の PR を残す", t => {
  const { head, run } = fixture(t);
  const parent = head("first", "parent");
  const child = head("mise.toml", `
[tasks.setup]
run = "mkdir prepared"
[tasks.ready]
run = "mkdir prepared/ready"
[tasks."check:one"]
depends = ["ready"]
run = "if test ! -e prepared/ready/one; then touch prepared/ready/one; exit 1; fi"
[tasks."check:two"]
run = "if test ! -e prepared/two; then touch prepared/two; exit 1; fi"
[tasks.check]
depends = ["check:one", "check:two"]
`, parent);
  const output = run(child, parent, { file: true });
  assert.equal(output.status, 0, output.stderr);
  const result = JSON.parse(output.stdout);
  assert.equal(result.status, "passed");
  assert.deepEqual(result.ordered[1].before, [102]);
  assert.deepEqual(result.remaining, [102, 101]);
  assert.deepEqual(result.groups, []);
  assert.equal(result.trials.length, 1);
  assert.deepEqual(result.trials[0].failed, []);
  assert.deepEqual(result.trials[0].unstable, ["check:one", "check:two"]);
  assert.ok(!("task" in result.trials[0]));
});

test("浅い clone に全 head があっても、欠けている親を含む履歴を取得してから重ねる", t => {
  const { head, run } = fixture(t);
  const middle = head("middle", "missing");
  const first = head("first", "parent", middle);
  const output = run(head("second", "child", first), first, { missingParent: middle });
  assert.equal(output.status, 0, output.stderr);
  const result = JSON.parse(output.stdout);
  assert.equal(result.checks, 1);
  assert.deepEqual(result.ordered[1].before, [102]);
});

test("重ねると落ちる 2 本は同じコピーで 1 回だけ再試行し、失敗した検査だけを絞る", t => {
  const { head, run, attempts } = fixture(t);
  const output = run(head("left", "a"), head("right", "b"));
  assert.equal(output.status, 1, output.stderr);
  const result = JSON.parse(output.stdout);
  assert.deepEqual(result.groups[0].excluded, [101, 102]);
  assert.deepEqual(result.groups[0].failed, ["check"]);
  assert.equal(result.trials.length, 4);
  const runs = readFileSync(attempts, "utf8").trim().split("\n").map(line => JSON.parse(line) as [string, boolean]);
  // 2 本を合わせた検査とその再試行、main、絞り込みの 2 回。最後の 2 回は ready なし。
  assert.deepEqual(runs.map(([, ready]) => ready), [true, true, true, false, false]);
  assert.equal(runs[0][0], runs[1][0]);
  assert.deepEqual(result.trials.map((r: { task?: string }) => r.task), [undefined, undefined, "check", "check"]);
});

test("Git の競合は検査の失敗と区別する", t => {
  const { head, run } = fixture(t);
  const output = run(head("same", "a"), head("same", "b"));
  assert.equal(output.status, 1, output.stderr);
  const result = JSON.parse(output.stdout);
  assert.equal(result.groups[0].conflict, 102);
  assert.deepEqual(result.groups[0].pulls, [101, 102]);
  assert.ok(!("checkMs" in result.trials[0]));
});

test("準備に失敗しても PR のせいにせず、作業コピーを片付ける", t => {
  const { head, run } = fixture(t);
  const output = run(head("bad-setup", "a"), head("right", "b"));
  assert.equal(output.status, 2, output.stderr);
  assert.match(output.stderr, /mise run setup に失敗/);
  assert.equal(output.stdout, "");
});
