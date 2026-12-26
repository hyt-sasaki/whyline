import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

for (const [command, missing] of [
  ["mise run 'check:missing'", "check:missing"],
  ["mise run --continue-on-error nope", "nope"],
]) {
  test(`report the task name in ${command}`, (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "whyline-skill-commands-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    writeFileSync(join(cwd, "mise.toml"), '[tasks.check]\nrun = "true"\n');
    writeFileSync(join(cwd, "SKILL.md"), [
      '`mise run --continue-on-error "check"`',
      "`mise run <タスク>`",
      `\`${command}\``,
    ].join("\n"));
    const trusted = [cwd, process.env.MISE_TRUSTED_CONFIG_PATHS].filter(Boolean).join(delimiter);
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "skill-commands.ts"), "."], {
      cwd, encoding: "utf8", timeout: 30_000, env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: trusted },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stderr.trim(), `SKILL.md:3: mise run ${missing} は存在しません`);
  });
}
