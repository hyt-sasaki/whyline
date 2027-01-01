import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { openInput } from "./hook-input.ts";

const kit = join(import.meta.dirname, "../..");
const retry = "whyline の残りの計画を取得できませんでした。ルートで `mise exec -- whyline query roadmap` を試してください。";
const goal = 'nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}';

// 雛形の mise.toml は、まだ公開していないバージョンを指す。mise に取りに行かせず、PATH に置いた whyline を使う。
process.env.MISE_DISABLE_TOOLS = "github:hyt-sasaki/whyline";

function checkQuery(cwd: string, args: string[], stdout: string, stderr: string) {
  const result = spawnSync(process.execPath, [join(kit, "src/main.ts"), "query", ...args], {
    cwd, encoding: "utf8", timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, stdout);
  assert.equal(result.stderr, stderr);
}

test("query roadmap explains the visible rows on stderr and keeps stdout for JSON lines", () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-roadmap-"));
  mkdirSync(join(temp.path, "ledger"));
  const note = "完了にできる GOAL、始められる GOAL、見直し条件のある決定を、1 行に 1 件で出します。完了条件を満たしていない進行中の GOAL と、実装待ちの要件は出ません。定義ファイル（ledger/）で確認してください。\n";
  function check(extra: string, stdout: string, stderr: string) {
    writeFileSync(join(temp.path, "ledger/project.cue"), `package ledger\n${goal}\n${extra}\n`);
    checkQuery(temp.path, ["roadmap"], stdout, stderr);
  }
  // The active goal is a candidate, but has no completion criteria.
  check("", "", note + "該当する項目は 0 件です。\n");
  // An active goal with a confirmed completion criterion is listed as ready to finish.
  check(`nodes: "GOAL-0001": {done_when: ["REQ-0001"], confirmed: ["REQ-0001"]}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "r", verify: "manual"}`,
    '{"next":"finish","id":"GOAL-0001"}\n', note);
  check('nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", revisit_if: "c"}',
    '{"next":"revisit","id":"DEC-0001"}\n', note);
});

test("query impact stays silent when no requirements are affected, even if acceptance is a file", () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-impact-"));
  mkdirSync(join(temp.path, "ledger"));
  writeFileSync(join(temp.path, "ledger/project.cue"), `package ledger\n${goal}\n`);
  writeFileSync(join(temp.path, "acceptance"), "");
  checkQuery(temp.path, ["impact", "GOAL-0001"], "", "");
});

test("the installed SessionStart commands pass the roadmap or a single explanation", async (t) => {
  using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-session-"));
  const root = temp.path;
  const installed = join(root, ".git/cli");
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: [installed, process.env.PATH].join(delimiter), MISE_TRUSTED_CONFIG_PATHS: root, CLAUDE_PROJECT_DIR: root };
  for (const name of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).trim().split("\n")) {
    delete env[name];
  }
  execFileSync("git", ["init", "-q", root], { env });
  execFileSync(process.execPath, [join(kit, "src/main.ts"), "init"], { cwd: root, env });
  const home = join(root, ".git");
  execFileSync("apm", ["install", join(kit, "apm"), "--target", "claude,codex"], {
    cwd: root, env: { ...env, HOME: home, APM_HOME: join(home, "apm-home") }, timeout: 30_000, stdio: "pipe",
  });
  const cwd = join(root, "src");
  mkdirSync(cwd);
  const commands = [".claude/settings.json", ".codex/hooks.json"].map((file) => {
    const groups = JSON.parse(readFileSync(join(root, file), "utf8")).hooks.SessionStart;
    assert.equal(groups.length, 1, file);
    assert.equal(groups[0].hooks.length, 1, file);
    const { command, timeout, type } = groups[0].hooks[0];
    assert.equal(type, "command", file);
    assert.equal(timeout, 5, file);
    return { file, command, timeout };
  });
  function check(expected: string, extra: NodeJS.ProcessEnv = {}) {
    for (const { file, command, timeout } of commands) {
      using input = openInput(JSON.stringify({ cwd, hook_event_name: "SessionStart", source: "startup" }));
      const result = spawnSync("/bin/sh", ["-c", command], {
        cwd, env: { ...env, ...extra }, encoding: "utf8", timeout: timeout * 1000,
        stdio: [input.fd, "pipe", "pipe"],
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, file + result.stderr);
      assert.equal(result.stderr, "", file);
      assert.equal(result.stdout, expected + "\n", file);
    }
  }
  const context = (output: string) => JSON.stringify({
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: `whyline query roadmap の出力:\n${output}` },
  });
  const cli = join(installed, "whyline");
  mkdirSync(installed);
  function query(script: string) {
    writeFileSync(cli, '#!/bin/sh\n[ "$*" = "query roadmap" ] || exit 1\n' + script + "\n", { mode: 0o755 });
  }

  await t.test("the hook sets NODE_NO_WARNINGS=1 even for a CLI that sends no explanation", () => {
    query('[ "$NODE_NO_WARNINGS" = 1 ]');
    check(context(""), { NODE_NO_WARNINGS: "0" });
  });
  query("echo partial; echo 'invalid ledger' >&2; exit 2");
  check(retry);
  await t.test("the hook passes stderr before stdout without changing either stream", () => {
    const rows = '{"next":"start","id":"GOAL-0001"}\n{"next":"revisit","id":"DEC-0001"}\n';
    query(`printf '%s' '${rows}'; printf 'note\\n' >&2`);
    check(context("note\n" + rows));
  });

  // The registered shell command must still work when mise cannot start Node.js.
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const name of ["mise", "sh"]) {
    symlinkSync(execFileSync("sh", ["-c", "command -v " + name], { encoding: "utf8" }).trim(), join(bin, name));
  }
  check(retry, { PATH: bin, MISE_DATA_DIR: join(root, "empty"), MISE_INSTALLS_DIR: join(root, "empty/installs") });
  unlinkSync(cli);
  check(retry);
});
