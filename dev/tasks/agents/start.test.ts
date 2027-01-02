import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { after, test, type TestContext } from "node:test";
import { gitOutput, localGit, noGitPrompt } from "../../modules/external/git.ts";
import { startReminder } from "./require-start.ts";
import { start as startBranch } from "./start.ts";

const startCommand = execFileSync("mise", [
  "config", "get", "--file", join(import.meta.dirname, "../../../mise.toml"), "tasks.start.run",
], { encoding: "utf8", timeout: 15_000 }).trimEnd();

// コピーした作業用リポジトリから、その隣の送信先を使う。
const bare = "../origin.git";

function repository(dir: string) {
  const cwd = join(dir, "work");
  // 呼び出し元の Git の環境変数や設定を渡さない。通信先は手元の bare だけ。
  const env = {
    PATH: process.env.PATH, HOME: dir, TMPDIR: dir, ...localGit, ...noGitPrompt,
    MISE_TRUSTED_CONFIG_PATHS: cwd, MISE_CEILING_PATHS: dir, MISE_SYSTEM_CONFIG_DIR: devNull, MISE_OFFLINE: "true",
  };
  const git = (...args: string[]) => gitOutput(["-c", "user.name=test", "-c", "user.email=test@example.invalid",
    ...args], { cwd, env, stdio: "pipe" }).trim();
  const origin = (...args: string[]) => git("-C", bare, ...args);
  return { cwd, env, git, origin };
}

// 初期状態を 1 回だけ作り、テストごとに作業用と送信先の両方をコピーする。
function prepare() {
  const dir = mkdtempSync(join(tmpdir(), "whyline-start-template-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const { cwd, git } = repository(dir);
  mkdirSync(cwd);
  git("init", "-q", "--template=", "-b", "main");
  writeFileSync(join(cwd, "mise.toml"), `[tasks.start]\nrun = ${JSON.stringify(startCommand)}\n`);
  symlinkSync(join(import.meta.dirname, "../.."), join(cwd, "dev"), "dir");
  git("add", "mise.toml", "dev");
  git("commit", "-qm", "parent");
  git("branch", "parent");
  const parent = git("rev-parse", "HEAD");
  git("commit", "--allow-empty", "-qm", "main");
  const main = git("rev-parse", "HEAD");
  git("clone", "-q", "--bare", "--template=", ".", bare);
  git("remote", "add", "origin", bare);
  git("fetch", "-q", "origin");
  git("commit", "--allow-empty", "-qm", "local only");
  const local = git("rev-parse", "HEAD");
  return { dir, parent, main, local };
}

const template = prepare();

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-start-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(template.dir, dir, { recursive: true, verbatimSymlinks: true });
  const { cwd, env, git, origin } = repository(dir);
  const { parent, main, local } = template;
  const hooks = join(cwd, ".git/hooks");
  mkdirSync(hooks, { recursive: true });
  const hook = (name: string, script: string) => writeFileSync(join(hooks, name), "#!/bin/sh\n" + script + "\n", { mode: 0o755 });
  hook("pre-push", "touch .git/checked\nexit 1");
  const checked = join(cwd, ".git/checked");
  const trace = join(dir, "trace");
  function start(args: string[], error?: RegExp, extra: NodeJS.ProcessEnv = {}) {
    writeFileSync(trace, "");
    const runEnv = { ...env, ...extra, GIT_TRACE: trace };
    // mise からの引数の受け渡しは既定値、オプション付き、番号なしの失敗の 3 例で確かめる。
    if (args.length ? !error : error) {
      const result = spawnSync("mise", ["run", "start", "--", ...args], {
        cwd, encoding: "utf8", timeout: 15_000, env: runEnv,
      });
      assert.ifError(result.error);
      assert.equal(result.status, error ? 1 : 0, result.stderr);
      if (error) assert.match(result.stderr, error);
    } else {
      const run = () => startBranch(args, cwd, runEnv);
      if (error) assert.throws(run, error);
      else run();
    }
    assert.equal(existsSync(checked), false);
    return readFileSync(trace, "utf8");
  }
  const reminder = (paths = ["a.ts"]) => startReminder(cwd, paths, env);
  return { git, origin, start, hook, reminder, env, cwd, checked, parent, main, local };
}

test("既定と指定した比較元から同じ SHA で作成し、初回の push だけ全検査を動かさない", t => {
  const { git, origin, start, checked, parent, main, local } = fixture(t);
  git("update-ref", "refs/heads/" + main, local);
  git("tag", "-a", "local-tag", "-m", "local tag", main);
  const trace = start(["512"], undefined, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "push.followTags", GIT_CONFIG_VALUE_0: "true" });
  assert.match(trace, /git push /);
  assert.equal(git("branch", "--show-current"), "issue/512");
  assert.equal(git("rev-parse", "--abbrev-ref", "@{upstream}"), "origin/issue/512");
  assert.equal(git("rev-parse", "HEAD"), main);
  assert.equal(origin("rev-parse", "refs/heads/issue/512"), main);
  assert.equal(origin("tag"), "");
  start(["513", "--base", "origin/parent", "--name", "topic/stack"]);
  assert.equal(git("branch", "--show-current"), "topic/stack");
  assert.equal(git("rev-parse", "--abbrev-ref", "@{upstream}"), "origin/topic/stack");
  assert.equal(git("rev-parse", "HEAD"), parent);
  assert.equal(git("rev-parse", "main"), local);
  assert.equal(origin("rev-parse", "main"), main);
  git("commit", "--allow-empty", "-qm", "next");
  assert.throws(() => git("push"));
  assert.ok(existsSync(checked));
  assert.equal(origin("rev-parse", "refs/heads/topic/stack"), parent);
});

test("引数の誤り、同名、未送信の比較元、通信失敗、未コミットの変更では切り替えも push もしない", t => {
  const { git, origin, start, cwd, main } = fixture(t);
  git("branch", "local-only");
  origin("update-ref", "refs/heads/taken", main);
  const before = [git("show-ref"), origin("show-ref")];
  function reject(args: string[], error: RegExp, env?: NodeJS.ProcessEnv) {
    assert.doesNotMatch(start(args, error, env), /git (?:switch|push) /);
  }
  reject([], /使い方.*Issue[\s\S]*issue\/<番号>/);
  for (const args of [["0"], ["1.5"], ["512", "--name"], ["512", "--extra", "a"]]) reject(args, /使い方.*Issue/);
  reject(["512", "--name", "bad..name"], /--name には有効な/);
  reject(["512", "--base", "main~1"], /--base には有効な/);
  reject(["512", "--base", "missing"], /git fetch origin/);
  reject(["512", "--base", "main"], /git fetch origin/);
  for (const name of ["taken", "local-only"]) reject(["512", "--name", name], /すでに.*--name/);
  reject(["512"], /origin.*アクセス権/, { GIT_ALLOW_PROTOCOL: "" });
  reject(["512"], /取得先と push 先/, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "remote.origin.pushurl", GIT_CONFIG_VALUE_0: cwd });
  writeFileSync(join(cwd, "work.txt"), "作業中");
  reject(["512"], /未コミット.*退避/);
  git("add", "work.txt");
  reject(["512"], /未コミット.*退避/);
  assert.equal(git("show", ":work.txt"), "作業中");
  assert.equal(git("branch", "--show-current"), "main");
  assert.deepEqual([git("show-ref"), origin("show-ref")], before);
});

test("照合後に同名のブランチができたら、更新可能な祖先でも同じ SHA でも成功にしない", t => {
  const { git, origin, hook, start, parent, main, local } = fixture(t);
  for (const [name, sha] of [["ancestor", parent], ["same", main]]) {
    hook("post-checkout", `if test "$(git symbolic-ref HEAD)" = refs/heads/${name}; then
  git --git-dir=${bare} update-ref refs/heads/${name} ${sha} ""
fi`);
    start(["512", "--name", name], /新規作成.*--name/);
    assert.equal(origin("rev-parse", "refs/heads/" + name), sha);
    assert.equal(git("branch", "--show-current"), "main");
    assert.equal(git("rev-parse", "HEAD"), local);
  }
});

test("切り替えた直後に送信先が変わるか、同じ内容のコミットが増えたら push しない", t => {
  const { git, origin, hook, start, local, cwd } = fixture(t);
  const before = origin("show-ref");
  git("init", "-q", "--bare", "--template=", "../other.git");
  const config = join(cwd, ".git", "redirect.inc");
  // 取得先と push 先がそろって変わるので、2 つを比べるだけでは気づけない。
  writeFileSync(config, '[url "../other.git"]\n  insteadOf = ../origin.git\n');
  const trace = start(["512", "--name", "redirect"], /取得先と push 先/, {
    GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "includeIf.onbranch:redirect.path", GIT_CONFIG_VALUE_0: config,
  });
  assert.match(trace, /git switch /);
  assert.doesNotMatch(trace, /git push /);
  assert.equal(git("-C", "../other.git", "for-each-ref"), "");
  assert.equal(git("branch", "--show-current"), "main");

  hook("post-checkout", `git update-ref HEAD ${local}`);
  assert.doesNotMatch(start(["512"], /git status.*git log/), /git push /);
  assert.equal(origin("show-ref"), before);
  assert.equal(git("rev-parse", "HEAD"), local);
  assert.equal(git("rev-parse", "main"), local);
});

const stopsMain = /mise run start -- <Issue の番号>/;
const stopsBranch = /mise run start` を引数なしで/;

test("着手の時刻をいま GitHub に残せるときだけ、編集を止めて残し方を出す", t => {
  const { git, reminder, cwd, main, local } = fixture(t);
  // 準備した main には手元だけのコミットがある。それでも main では止める。
  assert.match(reminder() ?? "", stopsMain);
  assert.equal(reminder([]), undefined, "リポジトリの中のファイルを編集しない");

  git("switch", "-q", "--detach", main);
  assert.match(reminder() ?? "", stopsMain, "ブランチ名がなく、origin/main にあるコミット");
  mkdirSync(join(cwd, ".git/rebase-merge"));
  assert.equal(reminder(), undefined, "rebase の途中");
  rmSync(join(cwd, ".git/rebase-merge"), { recursive: true });
  git("switch", "-q", "--detach", local);
  assert.equal(reminder(), undefined, "ブランチ名がなく、origin/main にないコミット");

  git("switch", "-q", "--no-track", "-c", "work", main);
  git("update-ref", "refs/remotes/origin/work", main);
  assert.match(reminder() ?? "", stopsBranch, "追跡先がなければ、同じ名前の参照があっても止める");
  git("branch", "-q", "--set-upstream-to=origin/main");
  assert.match(reminder() ?? "", stopsBranch, "追跡先が別の名前");
  git("branch", "-q", "--set-upstream-to=origin/work");
  assert.equal(reminder(), undefined, "追跡先が同じ名前");
  git("branch", "-q", "--unset-upstream");
  git("commit", "--allow-empty", "-qm", "next");
  assert.equal(reminder(), undefined, "手元だけのコミット");

  git("switch", "-q", "main");
  git("remote", "rename", "origin", "elsewhere");
  assert.equal(reminder(), undefined, "origin がない");
});

test("Claude Code と Codex の設定のコマンドが記録のない編集を止め、引数なしの start で記録すると通る。手元だけのコミットは送らない", t => {
  const { git, origin, start, reminder, env, cwd, parent, main } = fixture(t);
  git("switch", "-q", "--no-track", "-c", "work", main);
  writeFileSync(join(cwd, "work.txt"), "作業中");
  for (const [file, tool, input] of [
    [".claude/settings.json", "Write", { file_path: join(cwd, "a.ts"), content: "" }],
    [".codex/hooks.json", "apply_patch", { command: "*** Begin Patch\n*** Add File: a.ts\n+a\n*** End Patch" }],
  ] as const) {
    const { hooks: { PreToolUse: groups } } = JSON.parse(readFileSync(join(import.meta.dirname, "../../..", file), "utf8")) as
      { hooks: { PreToolUse: { matcher: string; hooks: { command: string }[] }[] } };
    const commands = groups.filter(({ matcher }) => new RegExp(matcher).test(tool))
      .flatMap(({ hooks }) => hooks.map(({ command }) => command)).filter(command => command.includes("require-start"));
    assert.equal(commands.length, 1, file);
    const result = spawnSync("/bin/sh", ["-c", commands[0]], {
      cwd, env, encoding: "utf8", timeout: 15_000,
      input: JSON.stringify({ cwd, hook_event_name: "PreToolUse", tool_name: tool, tool_input: input }),
    });
    assert.equal(result.status, 0, result.stderr);
    const { hookSpecificOutput: { permissionDecision, permissionDecisionReason } } = JSON.parse(result.stdout) as
      { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string } };
    assert.equal(permissionDecision, "deny");
    assert.match(permissionDecisionReason, stopsBranch);
  }
  assert.throws(() => start([], undefined, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "remote.origin.pushurl", GIT_CONFIG_VALUE_0: cwd }),
    /取得先と push 先/);
  // 手元の main が古くても、取得し直して記録する。
  origin("update-ref", "refs/heads/main", origin("commit-tree", main + "^{tree}", "-p", main, "-m", "newer"));
  assert.doesNotMatch(start([]), /git switch /);
  assert.equal(origin("rev-parse", "refs/heads/work"), main);
  assert.equal(readFileSync(join(cwd, "work.txt"), "utf8"), "作業中");
  assert.equal(reminder(), undefined);

  // origin に同じ名前のブランチがあれば、上書きせずに追跡先だけを設定する。
  origin("update-ref", "refs/heads/taken", parent);
  git("switch", "-q", "--no-track", "-c", "taken", main);
  assert.doesNotMatch(start([]), /git push /);
  assert.equal(origin("rev-parse", "refs/heads/taken"), parent);
  assert.equal(git("rev-parse", "--abbrev-ref", "@{upstream}"), "origin/taken");

  git("switch", "-q", "--no-track", "-c", "late", main);
  git("commit", "--allow-empty", "-qm", "next");
  git("update-ref", "refs/remotes/origin/late", "HEAD");
  const before = origin("show-ref");
  assert.throws(() => start([]), /手元だけのコミット.*git push -u origin late/);
  git("switch", "-q", "--detach");
  assert.throws(() => start([]), /使い方/);
  assert.equal(origin("show-ref"), before);
});
