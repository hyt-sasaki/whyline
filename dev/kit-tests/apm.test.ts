import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("apm/ installs only whyline and its whyline-check skill for Claude Code and Codex", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-apm-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "consumer");
  execFileSync("git", ["init", "-q", cwd]);

  const source = join(import.meta.dirname, "../../apm");
  const install = spawnSync("apm", ["install", source, "--target", "claude,codex"], {
    cwd, encoding: "utf8", timeout: 30_000,
    env: { ...process.env, HOME: dir, APM_HOME: join(dir, "apm-home") },
  });
  assert.ifError(install.error);
  assert.equal(install.status, 0, `apm install failed:\n${install.stdout}${install.stderr}`);

  const names = execFileSync("cue", ["export", "apm.lock.yaml", "-e", "[for dep in dependencies {dep.name}]"], {
    cwd, encoding: "utf8",
  });
  assert.deepEqual(JSON.parse(names), ["whyline"], "apm.lock.yaml must contain only the whyline dependency");

  const skill = readFileSync(join(source, ".apm/skills/whyline-check/SKILL.md"), "utf8");
  for (const path of [".claude/skills", ".agents/skills"]) {
    assert.deepEqual(readdirSync(join(cwd, path)), ["whyline-check"], `${path} must contain only whyline-check`);
    assert.equal(readFileSync(join(cwd, path, "whyline-check/SKILL.md"), "utf8"), skill, `wrong SKILL.md in ${path}`);
  }
});
