import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const kit = join(import.meta.dirname, "../..");
const source = join(kit, "apm");
const targets = [".claude/skills", ".agents/skills"];

function consumer(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-apm-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "consumer");
  execFileSync("git", ["init", "-q", cwd]);
  return cwd;
}

function installSkills(cwd: string) {
  const dir = dirname(cwd);
  const install = spawnSync("apm", ["install", source, "--target", "claude,codex"], {
    cwd, encoding: "utf8", timeout: 30_000,
    env: { ...process.env, HOME: dir, APM_HOME: join(dir, "apm-home") },
  });
  assert.ifError(install.error);
  assert.equal(install.status, 0, `apm install failed:\n${install.stdout}${install.stderr}`);
}

test("apm/ installs only whyline and its five skills for Claude Code and Codex", (t) => {
  const cwd = consumer(t);
  installSkills(cwd);

  const names = execFileSync("cue", ["export", "apm.lock.yaml", "-e", "[for dep in dependencies {dep.name}]"], {
    cwd, encoding: "utf8",
  });
  assert.deepEqual(JSON.parse(names), ["whyline"], "apm.lock.yaml must contain only the whyline dependency");

  const skills = ["whyline-change", "whyline-check", "whyline-inconsistency", "whyline-start", "whyline-upstream"];
  for (const path of targets) {
    assert.deepEqual(readdirSync(join(cwd, path)).sort(), skills, `unexpected skills in ${path}`);
    for (const name of skills) {
      const file = join(name, "SKILL.md");
      const expected = readFileSync(join(source, ".apm/skills", file), "utf8");
      assert.equal(readFileSync(join(cwd, path, file), "utf8"), expected, `wrong ${file} in ${path}`);
    }
  }
});

test("installed skills use only commands available after whyline init", (t) => {
  const cwd = consumer(t);
  execFileSync(process.execPath, [join(kit, "src/main.ts"), "init"], { cwd });
  installSkills(cwd);

  const trusted = [cwd, process.env.MISE_TRUSTED_CONFIG_PATHS].filter(Boolean).join(delimiter);
  for (const path of targets) {
    const check = spawnSync(process.execPath, [join(kit, "dev/skill-commands.ts"), path], {
      cwd, encoding: "utf8", timeout: 60_000,
      env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: trusted },
    });
    assert.ifError(check.error);
    assert.equal(check.status, 0, check.stdout + check.stderr);
  }
});
