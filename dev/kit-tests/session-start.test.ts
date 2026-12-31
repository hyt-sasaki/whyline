import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const kit = join(import.meta.dirname, "../..");
const retry = "whyline の残りの計画を取得できませんでした。ルートで `mise exec -- ./node_modules/.bin/whyline query roadmap` を試してください。";

test("the installed SessionStart commands pass the roadmap or a single explanation", () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-session-"));
  const root = temp.path;
  const env: NodeJS.ProcessEnv = { ...process.env, MISE_TRUSTED_CONFIG_PATHS: root, CLAUDE_PROJECT_DIR: root };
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
      const result = spawnSync("/bin/sh", ["-c", command], {
        cwd, env: { ...env, ...extra }, encoding: "utf8", timeout: timeout * 1000,
        input: JSON.stringify({ cwd, hook_event_name: "SessionStart", source: "startup" }),
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, file + result.stderr);
      assert.equal(result.stderr, "", file);
      assert.equal(result.stdout, expected + "\n", file);
    }
  }
  const context = (additionalContext: string) => JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } });
  const cli = join(root, "node_modules/.bin/whyline");
  mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
  function query(script: string) {
    writeFileSync(cli, '#!/bin/sh\n[ "$*" = "query roadmap" ] || exit 1\n' + script + "\n", { mode: 0o755 });
  }

  query("exit 0");
  check(context("完了にできる GOAL、始められる GOAL、見直し条件のある決定はありません。進行中の GOAL と実装待ちの要件は、この一覧に出ません。定義ファイル（ledger/）で確認してください。"));
  query("echo partial; echo 'invalid ledger' >&2; exit 2");
  check(retry);
  const rows = '{"next":"start","id":"GOAL-0001"}\n{"next":"revisit","id":"DEC-0001"}\n';
  query(`printf '%s' '${rows}'`);
  check(context("完了にできる GOAL、始められる GOAL、見直し条件のある決定（whyline query roadmap の出力。1 行に 1 件。進行中の GOAL と実装待ちの要件は出ません）:\n" + rows));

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
