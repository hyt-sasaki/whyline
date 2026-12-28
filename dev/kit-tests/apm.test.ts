import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { nodePermissions } from "../../src/kernel/permissions.ts";
import { meta as guard } from "../../src/tools/guard.ts";
import { sandbox } from "../sandbox.ts";

const kit = join(import.meta.dirname, "../..");
const source = join(kit, "apm");
const targets = [".claude/skills", ".agents/skills"];

// Even when invoked by a Git hook, only use the temporary repositories.
for (const name of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).trim().split("\n")) {
  delete process.env[name];
}

function consumer(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-apm-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "consumer");
  execFileSync("git", ["init", "-q", cwd]);
  return cwd;
}

function installSkills(cwd: string, dir = dirname(cwd)) {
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

test("the packed kit guards edits before opt-in and only the chosen commands after opt-in", () => {
  sandbox((root) => {
    installSkills(root, join(root, ".git"));
    appendFileSync(join(root, ".gitignore"), "\nnode_modules/\n");
    const git = (...args: string[]) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: root });
    const commit = () => git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
    git("add", "-A");
    commit();
    const read = (file: string) => readFileSync(join(root, file), "utf8");
    const env = { ...process.env, MISE_TRUSTED_CONFIG_PATHS: root, CLAUDE_PROJECT_DIR: root };
    assert.equal(existsSync(join(root, "policy")), false);
    for (const file of ["mise.toml", "mise.lock"]) assert.doesNotMatch(read(file), /open-policy-agent/);
    function check() {
      const result = spawnSync("mise", ["run", "check"], { cwd: root, env, encoding: "utf8", timeout: 60_000 });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return result.stdout + result.stderr;
    }
    assert.match(check(), /コマンドの決まり：なし/);

    // Run the installed commands from below the root. Shell examples are hook input only.
    const cwd = join(root, "src");
    mkdirSync(cwd);
    writeFileSync(join(cwd, "work.ts"), "// implementation\n");
    // Each Node process reports once. The installed hooks must start just the restricted guard.
    const spy = join(root, ".git", "guard-argv.mjs");
    writeFileSync(spy, "console.error(JSON.stringify(process.execArgv));\n");
    const flags = nodePermissions(guard.category, [realpathSync(root), realpathSync(join(root, "node_modules/@whyline/kit"))]);
    const report = JSON.stringify(flags) + "\n";
    const NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --import=${pathToFileURL(spy).href}`;
    // A system Node earlier on PATH may not understand the project's permission flags.
    const system = join(root, ".git", "bin");
    mkdirSync(system);
    writeFileSync(join(system, "node"), "#!/bin/sh\nexit 9\n", { mode: 0o755 });
    const PATH = [system, process.env.PATH].join(delimiter);
    function hook(file: string) {
      // Copying the flags would also pass the runtime check until a category changes.
      assert.doesNotMatch(read(file) + read(join(dirname(file), "hooks/apm/guard.sh")), /--permission|--allow-/);
      const { hooks } = JSON.parse(read(file));
      assert.equal(hooks.SessionStart.length, 1, file);
      const groups: { matcher: string; hooks: { command: string }[] }[] = hooks.PreToolUse;
      function run(tool_name: string, input: string) {
        const matches = groups.filter(({ matcher }) => new RegExp(matcher).test(tool_name));
        const commands = matches.flatMap((group) => group.hooks);
        assert.equal(commands.length, 1, file + " " + tool_name);
        if (tool_name === "Bash") assert.equal(matches[0].matcher, "^Bash$");
        const { stdout, stderr, status, error } = spawnSync("sh", ["-c", commands[0].command], {
          cwd, env: { ...env, NODE_OPTIONS, PATH }, encoding: "utf8", timeout: 10_000, input,
        });
        assert.ifError(error);
        assert.ok(stderr.startsWith(report), file + " " + tool_name + ": " + stderr);
        return { stdout, status, stderr: stderr.slice(report.length) };
      }
      // Unreadable input must leave the user free to fix the project (exit 2 would block).
      const invalid = run("Bash", "not JSON");
      assert.equal(invalid.status, 1, invalid.stderr);
      assert.equal(invalid.stdout, "");
      assert.match(invalid.stderr, /^whyline guard: .+\n$/);
      return (tool_name: string, tool_input: Record<string, string>) => {
        const { stdout, status, stderr } = run(tool_name, JSON.stringify({ cwd, hook_event_name: "PreToolUse", tool_name, tool_input }));
        assert.equal(status, 0, stderr);
        assert.equal(stderr, "", file + " " + tool_name);
        if (!stdout) return;
        const output = JSON.parse(stdout).hookSpecificOutput;
        assert.equal(output.hookEventName, "PreToolUse", stdout);
        assert.equal(output.permissionDecision, "deny", stdout);
        return output.permissionDecisionReason;
      };
    }
    const claude = hook(".claude/settings.json");
    const codex = hook(".codex/hooks.json");
    const path = "../policy/shell.rego";
    assert.equal(claude("Write", { file_path: "more.ts" }), undefined);
    for (const name of ["Edit", "Write"]) assert.match(claude(name, { file_path: path }), /policy\/shell.rego/);
    assert.match(claude("NotebookEdit", { notebook_path: path }), /policy\/shell.rego/);
    assert.match(codex("apply_patch", { command: `*** Begin Patch\n*** Add File: ${path}\n+x\n*** End Patch` }), /policy\/shell.rego/);
    const reset = { command: "git reset --hard HEAD~1" };
    for (const run of [claude, codex]) assert.equal(run("Bash", reset), undefined);

    const skill = read(".agents/skills/whyline-start/SKILL.md");
    const example = skill.match(/```rego\n([\s\S]+?)```/)?.[1] ?? assert.fail("missing Rego example");
    const rows = (text: string) => text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
    assert.deepEqual(rows(example), rows(readFileSync(join(kit, "policy/shell.rego"), "utf8")));
    // Use the already installed patch version so the test doesn't need to fetch releases.
    const opa = "aqua:open-policy-agent/opa";
    const version = execFileSync("mise", ["current", opa], { cwd: kit, encoding: "utf8" }).trim();
    execFileSync("mise", ["use", "--path", "mise.toml", `${opa}@${version}`], {
      cwd: root, env: { ...env, MISE_OFFLINE: "true" }, stdio: "pipe", timeout: 30_000,
    });
    for (const file of ["mise.toml", "mise.lock"]) assert.ok(read(file).includes(opa), file);
    mkdirSync(join(root, "policy"));
    const chosen = rows(example).filter((line) => !line.startsWith("deny") || line.endsWith(".git_reset_hard"));
    writeFileSync(join(root, "policy/shell.rego"), chosen.join("\n") + "\n");
    git("add", "policy", "mise.toml", "mise.lock");
    commit();
    assert.doesNotMatch(check(), /コマンドの決まり：なし/);
    for (const run of [claude, codex]) {
      assert.match(run("Bash", reset), /git reset --hard/);
      assert.equal(run("Bash", { command: "git clean -fd" }), undefined);
    }
  });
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
