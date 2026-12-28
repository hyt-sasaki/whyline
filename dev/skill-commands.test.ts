import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";

function check(t: TestContext, lines: string[], env: NodeJS.ProcessEnv = {}) {
  const cwd = mkdtempSync(join(env.HOME ?? tmpdir(), "whyline-skill-commands-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "mise-tasks"));
  const script = join(cwd, "mise-tasks", "untouched");
  writeFileSync(script, "#!/bin/sh\ntouch task-ran\n", { mode: 0o600 });
  writeFileSync(join(cwd, "mise.toml"), `
[tasks.check]
alias = "verify"
run = "touch task-ran"
[tasks."check:ci"]
run = "touch task-ran"
[tasks.broken]
depends = ["missing-dependency"]
run = "touch task-ran"
`);
  writeFileSync(join(cwd, "SKILL.md"), lines.join("\n"));
  const trusted = [cwd, process.env.MISE_TRUSTED_CONFIG_PATHS].filter(Boolean).join(delimiter);
  const result = spawnSync(process.execPath, [join(import.meta.dirname, "skill-commands.ts"), "."], {
    cwd, encoding: "utf8", timeout: 30_000, env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: trusted, ...env },
  });
  assert.ifError(result.error);
  assert.equal(statSync(script).mode & 0o111, 0, "the check made a file executable");
  assert.equal(existsSync(join(cwd, "task-ran")), false, "the check ran a task");
  assert.equal(existsSync(join(cwd, "shell-ran")), false, "the check ran a shell command");
  return result;
}

test("report the location and full name of each unknown whyline query target", (t) => {
  const result = check(t, [
    "whyline query plan",
    "Run `whyline query plan`.",
    "```sh",
    "whyline query roadmap && ./node_modules/.bin/whyline query 'check'",
    "```",
  ]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim(), [
    "SKILL.md:2: whyline query plan は存在しません",
    "SKILL.md:4: whyline query check は存在しません",
  ].join("\n"));
});

test("accept whyline query targets without checking arguments or placeholders", (t) => {
  const result = check(t, [
    "`whyline query impact REQ-0001`",
    "`whyline query roadmap`",
    "`whyline check --base origin/main`",
    "`whyline query <対象>`",
    "`whyline query [対象]`",
    "`whyline query`",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
});

const missingTasks = [
  ["mise run 'check:missing'", "check:missing"],
  ["mise run --continue-on-error nope", "nope"],
  ["mise run --jobs 4 nope", "nope"],
  ["mise run -q nope", "nope"],
  ["mise run -qy untouched", "untouched"],
  ["mise run -v -j2 'no such task'", "no such task"],
  ['mise run check:ci ::: "nope"', "nope"],
  ["mise run missing -- <PR 本文のファイル>", "missing"],
  ["mise run --jobs 4 missing <番号>", "missing"],
  ['mise run -q check ::: "nope" -- <base> <head>', "nope"],
  ["mise run <タスク> ::: missing", "missing"],
] as const;

test("report each missing task on its own line", async (t) => {
  const valid = ['`mise run --continue-on-error "check"`', "`mise run <タスク>`"];
  const result = check(t, [...valid, ...missingTasks.map(([command]) => `\`${command}\``)]);
  assert.equal(result.status, 1, result.stderr);
  const reports = result.stderr.trim().split("\n");
  assert.equal(reports.length, missingTasks.length, result.stderr);
  for (const [i, [command, missing]] of missingTasks.entries()) {
    await t.test(`report the task name in ${command}`, () => {
      assert.equal(reports[i], `SKILL.md:${valid.length + i + 1}: mise run ${missing} は存在しません`);
    });
  }
});

test("let mise resolve options, quoted names, aliases and multiple tasks without running them", (t) => {
  const result = check(t, [
    "`mise run --jobs 4 check`",
    "`mise run -q check:ci`",
    "`mise run -j4 'verify' ::: check:ci`",
    '`mise run --jobs="4" ch"ec"k`',
    "`mise run -osummary check>shell-ran`",
    "`mise run check -- --cd somewhere`",
    "`mise run <タスク>`",
    "`mise run --jobs 4 <タスク>`",
    '`mise run -q "check:<種類>"`',
    "`mise run check -- <PR 本文のファイル>`",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
});

test("keep quoted separators literal and check each command without starting a shell", (t) => {
  const result = check(t, [
    "```sh",
    'mise run check "a ; mise run literal" "$(touch shell-ran)" `touch shell-ran` ; touch shell-ran',
    "mise run --force check && mise run -q 'one' | mise run \\",
    "  --jobs 4 two",
    "```",
  ]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim(), [
    "SKILL.md:3: mise run one は存在しません",
    "SKILL.md:3: mise run two は存在しません",
  ].join("\n"));
});

for (const args of [
  "--jobs four check", "broken", "--unknown check", '"unclosed',
  "broken -- <file>", "--jobs four <タスク>", "--jobs <数> check",
]) {
  test(`do not report a missing task for ${args}`, (t) => {
    const result = check(t, [`\`mise run ${args}\``]);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /SKILL\.md:1:/);
    assert.doesNotMatch(result.stderr, /は存在しません|__whyline_/);
  });
}

for (const args of [
  '"--dry-run=false"', "--at-setup 'touch shell-ran'", '--c"d"=nested', "-q'Cnested'",
  "<タスク> -- ::: --cd=<場所>",
]) {
  test(`reject unsafe mise arguments after splitting ${args}`, (t) => {
    const result = check(t, [`\`mise run ${args} check\``]);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /SKILL\.md:1: .*使えません/);
    assert.doesNotMatch(result.stderr, /__whyline_/);
  });
}

test("a missing mise is a check failure", (t) => {
  const result = check(t, ["`mise run check`"], { PATH: "" });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /SKILL\.md:1: .*mise.*ENOENT/);
  assert.doesNotMatch(result.stderr, /は存在しません/);
});

test("ignore global TOML and file tasks even when the project is under HOME", (t) => {
  const home = mkdtempSync(join(tmpdir(), "whyline-global-mise-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const config = join(home, ".config", "mise");
  mkdirSync(join(config, "tasks"), { recursive: true });
  const global = join(config, "config.toml");
  writeFileSync(global, '[tasks.onlyglobal]\nrun = "touch task-ran"\n');
  writeFileSync(join(config, "tasks", "userscript"), "#!/bin/sh\ntouch task-ran\n", { mode: 0o700 });
  const result = check(t, [
    "`mise run --jobs 4 check`",
    "`mise run -q onlyglobal`",
    "`mise run verify ::: onlyglobal`",
    "`mise run userscript`",
  ], {
    HOME: home, XDG_CONFIG_HOME: join(home, ".config"), MISE_TRUSTED_CONFIG_PATHS: home,
    MISE_CONFIG_DIR: config, MISE_GLOBAL_CONFIG_FILE: global,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim(), [
    "SKILL.md:2: mise run onlyglobal は存在しません",
    "SKILL.md:3: mise run onlyglobal は存在しません",
    "SKILL.md:4: mise run userscript は存在しません",
  ].join("\n"));
});
