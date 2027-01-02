import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { GROUP, KIT, REQ, ledger, pathWithoutCue } from "../../test-support/run.ts";
import { inTime } from "../../test-support/hook-in-time.ts";
import { LATE } from "../../src/external/agent-hook.ts";
import { nodePermissions } from "../../src/kernel/permissions.ts";
import { meta as check } from "../../src/tools/check.ts";
import { hookAnswer, hookGroups } from "../modules/external/agent-hooks.ts";
import { sandbox } from "../tasks/kit/sandbox.ts";
import { openInput } from "./hook-input.ts";
import { moveToMise } from "./mise-kit.ts";

// 雛形の mise.toml は、まだ公開していないバージョンを指す。mise に取りに行かせず、PATH に置いた whyline を使う。
process.env.MISE_DISABLE_TOOLS = "github:hyt-sasaki/whyline";

test("ledger/ に違反が残ったまま編集すると、導入した PostToolUse のフックは、編集を止めずに直し方を返す", () => {
  for (const name of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).trim().split("\n")) {
    delete process.env[name];
  }
  sandbox((dir) => {
    using installed = moveToMise(dir);
    const root = join(dir, "product with spaces");
    const files = readdirSync(dir);
    mkdirSync(root);
    for (const file of files) renameSync(join(dir, file), join(root, file));
    execFileSync("apm", ["install", join(KIT, "apm"), "--target", "claude,codex"], {
      cwd: root, env: { ...process.env, HOME: dir, APM_HOME: join(dir, "apm-home") }, timeout: 30_000,
    });
    const cwd = join(root, "src");
    mkdirSync(cwd);
    const nested = join(root, "vendor");
    execFileSync("git", ["init", "-q", "--separate-git-dir", join(root, ".git/vendor"), nested], { cwd: root });
    const PATH = [installed.bin, pathWithoutCue("mise", "sh", "dirname", "readlink")].join(delimiter);
    const noCue = [installed.bin, pathWithoutCue("node", "sh", "dirname", "readlink")].join(delimiter);
    const project = join(root, "ledger/project.cue");
    const script = join(root, ".git/args.mjs");
    writeFileSync(script, "console.error(JSON.stringify(process.execArgv));\n");
    const flags = nodePermissions(check.category, [realpathSync(root), realpathSync(installed.root)]);
    const NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --import=${pathToFileURL(script).href}`;

    const agents = [
      { file: ".claude/settings.json", tools: ["Edit", "Write", "NotebookEdit"] },
      { file: ".codex/hooks.json", tools: ["apply_patch"] },
    ].map(({ file, tools }) => {
      const groups = hookGroups(join(root, file), "PostToolUse");
      const commands = (tool: string) => groups.filter(({ matcher = "" }) => new RegExp(matcher).test(tool)).flatMap(g => g.hooks);
      for (const other of ["Bash", "Read"]) assert.deepEqual(commands(other), [], file);
      const CLAUDE_PROJECT_DIR = file.startsWith(".claude/") ? root : undefined;
      function run(tool_name = tools[0], from = cwd, extra: NodeJS.ProcessEnv = {}) {
        const hooks = commands(tool_name);
        assert.equal(hooks.length, 1, file + " " + tool_name);
        assert.equal(hooks[0].timeout, 2);
        return inTime(LATE, () => {
          using input = openInput(JSON.stringify({ cwd: from, hook_event_name: "PostToolUse", tool_name, tool_input: {} }));
          const { status, stdout, stderr, error } = spawnSync("sh", ["-c", hooks[0].command], {
            cwd: from, encoding: "utf8", timeout: 10_000,
            env: { ...process.env, PATH, MISE_TRUSTED_CONFIG_PATHS: root, CLAUDE_PROJECT_DIR, ...extra },
            stdio: [input.fd, "pipe", "pipe"],
          });
          assert.ifError(error);
          return { status, stdout, stderr };
        });
      }
      assert.deepEqual(run(), { status: 0, stdout: "", stderr: "" });
      assert.deepEqual(run(tools[0], nested, { NODE_OPTIONS }), {
        status: 0, stdout: "", stderr: JSON.stringify([...flags, "--single-threaded"]) + "\n",
      });
      // Without CUE, do not fall back to the PreToolUse guard.
      const failed = run(tools[0], cwd, { PATH: noCue });
      assert.deepEqual({ status: failed.status, stdout: failed.stdout }, { status: 1, stdout: "" });
      assert.match(failed.stderr, /cannot evaluate: .*cue.*permissions\.json/);
      return { run, tools };
    });

    writeFileSync(project, ledger(REQ, GROUP));
    const result = spawnSync(join(installed.bin, "whyline"), ["check"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1, result.stderr);
    const { rule, id, message, fix } = JSON.parse(result.stdout.split("\n")[0]) as Record<"rule" | "id" | "message" | "fix", string>;
    assert.equal(rule, "REQ-nwaz");
    for (const { run, tools } of agents) {
      for (const tool of tools) {
        const { status, stdout, stderr } = run(tool, nested);
        assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
        const response = hookAnswer(stdout);
        const { additionalContext = "" } = response.hookSpecificOutput;
        assert.deepEqual(response, { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } });
        for (const part of [rule, id, message, fix]) assert.ok(additionalContext.includes(part), stdout);
      }
    }
    writeFileSync(project, ledger(`error("${"x".repeat(10_000)}")`));
    for (const { run } of agents) {
      const { status, stdout, stderr } = run();
      assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
      assert.ok(hookAnswer(stdout).hookSpecificOutput.additionalContext?.includes("mise exec -- whyline check"));
    }
    execFileSync("git", ["branch", "-m", "topic"], { cwd: root });
    for (const { run } of agents) {
      const { status, stdout, stderr } = run();
      assert.deepEqual({ status, stdout }, { status: 1, stdout: "" });
      assert.match(stderr, /^cannot evaluate: 比べる元のコミットがありません/);
    }
  });
});

test("対応していない Node.js で動かすと、フックのオプションを受け付けないバージョンでも、CLI と 2 つのフックが必要なバージョンを知らせる", () => {
  sandbox((root) => {
    using installed = moveToMise(root);
    const manifest = join(installed.root, "package.json");
    const pkg = JSON.parse(readFileSync(manifest, "utf8")) as { engines: { node: string } };
    const requireNode = (node: unknown) => writeFileSync(manifest, JSON.stringify({ ...pkg, engines: { node } }));
    const check = () => spawnSync(join(installed.bin, "whyline"), ["check"], {
      cwd: root, encoding: "utf8", timeout: 10_000,
    });
    const supported = check();
    assert.equal(supported.status, 0, supported.stderr);
    assert.notEqual(supported.stdout.trim(), "");
    for (const range of ["^1.2.3", ">=1.2", ">=1.2.3 || >=2.0.0", null, undefined]) {
      requireNode(range);
      const bad = check();
      assert.equal(bad.status, 2, bad.stderr);
      assert.match(bad.stderr, /engines\.node/);
    }

    const hooks = join(root, ".claude/hooks/apm");
    mkdirSync(hooks, { recursive: true });
    const script = join(hooks, "guard.sh");
    copyFileSync(join(KIT, "apm/.apm/hooks/guard.sh"), script);
    const PATH = pathWithoutCue("cue", "sh", "readlink");
    writeFileSync(join(PATH, "node"), `#!/bin/sh
case "$1" in -*) [ -z "$REJECT_OPTIONS" ] || exit "$REJECT_OPTIONS" ;; esac
exec "$REAL_NODE" "$@"
`, { mode: 0o755 });
    function hook(reject: string, ...args: string[]) {
      return spawnSync("sh", [script, ...args], {
        cwd: root, encoding: "utf8", timeout: 10_000,
        env: { ...process.env, PATH: [installed.bin, PATH].join(delimiter), REAL_NODE: process.execPath, REJECT_OPTIONS: reject },
      });
    }

    // mise は、入れていないツールの名前でも shim を置く。shim は mise へのリンクなので、CLI と取り違えない。
    const shims = join(PATH, "shims");
    mkdirSync(shims);
    symlinkSync("/bin/sh", join(shims, "whyline"));
    for (const args of [[], ["edit-feedback"]]) {
      const missing = spawnSync("sh", [script, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, PATH: [shims, PATH].join(delimiter) } });
      assert.deepEqual({ status: missing.status, stdout: missing.stdout }, { status: 1, stdout: "" });
      assert.match(missing.stderr, /mise install/);
    }

    // An unrelated option error must never start the real guard without restrictions.
    requireNode(pkg.engines.node);
    assert.equal(hook("9").status, 9);
    const [major, minor, patch] = process.versions.node.split(".").map(Number);
    const future = `${major}.${minor}.${patch + 1}`;
    requireNode(`>=${future}`);
    assert.equal(hook("7").status, 7);
    for (const reject of ["", "9"]) {
      const before = hook(reject);
      assert.equal(before.status, 0, before.stderr);
      const response = hookAnswer(before.stdout);
      const { additionalContext = "" } = response.hookSpecificOutput;
      assert.deepEqual(response, { hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext } });
      for (const version of [future, process.versions.node]) assert.ok(additionalContext.includes(version), before.stdout);

      const after = hook(reject, "edit-feedback");
      assert.equal(after.status, 1, after.stderr);
      assert.equal(after.stdout, "");
      assert.ok(after.stderr.includes(additionalContext), after.stderr);
    }
  });
});
