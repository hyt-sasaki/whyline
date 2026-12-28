import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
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
  execFileSync("git", ["init", "-qb", "main", cwd]);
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

const start = readFileSync(join(source, ".apm/skills/whyline-start/SKILL.md"), "utf8");
const step = (n: number) => start.split(`\n${n}. `)[1]?.split(`\n${n + 1}. `)[0] ?? assert.fail(`missing step ${n}`);
const vendor = "vendor/whyline-kit.tgz";

function installCli(cwd: string) {
  const dir = dirname(cwd);
  const packed = execFileSync("npm", ["pack", "--silent", "--pack-destination", dir], { cwd: kit, encoding: "utf8" });
  const tarball = join(dir, packed.trim());

  // Follow the example without evaluating Markdown as shell code.
  const setup = step(4).replaceAll("<配布物のパス>.tgz", tarball);
  if (setup.includes("`mkdir -p vendor`")) mkdirSync(join(cwd, "vendor"));
  if (setup.includes('`cp "' + tarball + '" ' + vendor + '`')) copyFileSync(tarball, join(cwd, vendor));
  const [install, file, types] = setup.match(/`npm install --save-dev "([^"]+\.tgz)" typescript (@types\/node@\d+)`/)
    ?? assert.fail("missing npm install example in step 4");
  assert.ok(file === tarball || file === `./${vendor}`, `unexpected kit path: ${file}`);
  execFileSync("npm", ["install", "--save-dev", file, "typescript", types, "--no-audit", "--no-fund"], {
    cwd, timeout: 90_000, stdio: "pipe",
  });
  if (setup.indexOf("`npm pkg set type=module`") > setup.indexOf(install)) {
    execFileSync("npm", ["pkg", "set", "type=module"], { cwd });
  }
  return tarball;
}

function initialize(cwd: string) {
  const tarball = installCli(cwd);
  installSkills(cwd);
  execFileSync("./node_modules/.bin/whyline", ["init"], { cwd });
  appendFileSync(join(cwd, ".gitignore"), "\nnode_modules/\n");
  execFileSync("git", ["add", "-A"], { cwd });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "-qm", "fixture"], { cwd });
  return tarball;
}

test("whyline-start installs the CLI in a clone with an empty npm cache", (t) => {
  const cwd = consumer(t);
  const dir = dirname(cwd);
  const tarball = initialize(cwd);
  unlinkSync(tarball);
  const clone = join(dir, "elsewhere/clone");
  execFileSync("git", ["clone", "-q", "--no-local", cwd, clone]);
  const cache = mkdtempSync(join(dir, "npm-cache-"));
  execFileSync("npm", ["ci", "--cache", cache, "--no-audit", "--no-fund"], {
    cwd: clone, timeout: 90_000, stdio: "pipe",
  });
  assert.ok(existsSync(join(clone, "node_modules/.bin/whyline")));
  assert.ok(step(8).includes("`" + vendor + "`"), "commit the tarball in step 8");
  const read = (name: string) => JSON.parse(readFileSync(join(clone, name), "utf8"));
  const lock = read("package-lock.json").packages;
  assert.equal(read("package.json").devDependencies["@whyline/kit"], `file:${vendor}`);
  assert.equal(lock[""].devDependencies["@whyline/kit"], `file:${vendor}`);
  assert.equal(lock["node_modules/@whyline/kit"].resolved, `file:${vendor}`);
  const paths = execFileSync("cue", ["export", "ledger/paths.cue", "-e", "paths"], { cwd: clone, encoding: "utf8" });
  assert.equal(JSON.parse(paths)["vendor/"], "hard");
  execFileSync("mise", ["run", "check"], {
    cwd: clone, env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: clone }, timeout: 60_000, stdio: "pipe",
  });
});

test("whyline-start replaces an existing CommonJS type in step 4", (t) => {
  const cwd = consumer(t);
  writeFileSync(join(cwd, "package.json"), '{"type":"commonjs"}\n');
  installCli(cwd);
  assert.equal(JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")).type, "module");
});

test("whyline-start checks the example and a pending test using import.meta on the first run", (t) => {
  const cwd = consumer(t);
  initialize(cwd);
  const example = step(10).match(/```cue\n([\s\S]+?)```/)?.[1] ?? assert.fail("missing CUE example in step 10");
  const project = join(cwd, "ledger/project.cue");
  writeFileSync(project, example);
  const report = execFileSync("./node_modules/.bin/whyline", ["check"], { cwd, encoding: "utf8" });
  assert.equal(JSON.parse(report).violations, 0);
  const nodes: Record<string, { kind: string; verify?: string }> = JSON.parse(
    execFileSync("cue", ["export", "ledger/project.cue", "-e", "nodes"], { cwd, encoding: "utf8" }),
  );
  assert.deepEqual(Object.values(nodes).map((node) => node.kind).sort(), ["Goal", "Group", "Req"]);

  // Switch the example from manual verification to the acceptance test in step 11.
  const [req, node] = Object.entries(nodes).find(([, n]) => n.kind === "Req") ?? assert.fail("missing REQ");
  assert.equal(node.verify, "manual");
  node.verify = "test";
  writeFileSync(project, `package ledger\nnodes: ${JSON.stringify(nodes)}\n`);
  mkdirSync(join(cwd, "ledger/pending"));
  writeFileSync(join(cwd, `ledger/pending/${req}.cue`), `package ledger\npending: "${req}": true\n`);
  mkdirSync(join(cwd, "acceptance"));
  writeFileSync(join(cwd, `acceptance/${req}.memo.test.ts`), `import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
test("add a memo", () => {
  const cli = fileURLToPath(new URL("../src/memo.ts", import.meta.url));
  assert.equal(spawnSync(process.execPath, [cli, "add", "牛乳"]).status, 0);
  assert.equal(readFileSync(new URL("../memos.txt", import.meta.url), "utf8"), "牛乳\\n");
});
`);
  const result = spawnSync("mise", ["run", "check"], {
    cwd, env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: cwd }, timeout: 60_000, encoding: "utf8",
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, new RegExp(`"verdict":"pending","id":"${req}".*add a memo`));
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
    function hook(file: string) {
      const { hooks } = JSON.parse(read(file));
      assert.equal(hooks.SessionStart.length, 1, file);
      const groups: { matcher: string; hooks: { command: string }[] }[] = hooks.PreToolUse;
      return (tool_name: string, tool_input: Record<string, string>) => {
        const matches = groups.filter(({ matcher }) => new RegExp(matcher).test(tool_name));
        const commands = matches.flatMap((group) => group.hooks);
        assert.equal(commands.length, 1, file + " " + tool_name);
        if (tool_name === "Bash") assert.equal(matches[0].matcher, "^Bash$");
        const stdout = execFileSync("sh", ["-c", commands[0].command], {
          cwd, env, encoding: "utf8", timeout: 10_000,
          input: JSON.stringify({ cwd, hook_event_name: "PreToolUse", tool_name, tool_input }),
        });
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
