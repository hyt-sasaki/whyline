import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { GROUP, KIT, REQ, ledger, pathWithoutCue } from "../../acceptance/run.ts";
import { nodePermissions } from "../../src/kernel/permissions.ts";
import { meta as check } from "../../src/tools/check.ts";
import { sandbox } from "../sandbox.ts";

test("the installed PostToolUse hooks return fixes without blocking edits", () => {
  for (const name of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).trim().split("\n")) {
    delete process.env[name];
  }
  sandbox((dir) => {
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
    const PATH = pathWithoutCue("mise", "sh", "dirname", "readlink");
    const noCue = pathWithoutCue("node", "sh", "dirname");
    const project = join(root, "ledger/project.cue");
    const script = join(root, ".git/args.mjs");
    writeFileSync(script, "console.error(JSON.stringify(process.execArgv));\n");
    const flags = nodePermissions(check.category, [realpathSync(root), realpathSync(join(root, "node_modules/@whyline/kit"))]);
    const NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --import=${pathToFileURL(script).href}`;

    const agents = [
      { file: ".claude/settings.json", tools: ["Edit", "Write", "NotebookEdit"] },
      { file: ".codex/hooks.json", tools: ["apply_patch"] },
    ].map(({ file, tools }) => {
      const groups: { matcher: string; hooks: { command: string; timeout: number }[] }[] =
        JSON.parse(readFileSync(join(root, file), "utf8")).hooks.PostToolUse ?? [];
      const commands = (tool: string) => groups.filter(({ matcher }) => new RegExp(matcher).test(tool)).flatMap(g => g.hooks);
      for (const other of ["Bash", "Read"]) assert.deepEqual(commands(other), [], file);
      const CLAUDE_PROJECT_DIR = file.startsWith(".claude/") ? root : undefined;
      function run(tool_name = tools[0], from = cwd, extra: NodeJS.ProcessEnv = {}) {
        const hooks = commands(tool_name);
        assert.equal(hooks.length, 1, file + " " + tool_name);
        assert.equal(hooks[0].timeout, 2);
        const { status, stdout, stderr, error } = spawnSync("sh", ["-c", hooks[0].command], {
          cwd: from, encoding: "utf8", timeout: 10_000,
          env: { ...process.env, PATH, MISE_TRUSTED_CONFIG_PATHS: root, CLAUDE_PROJECT_DIR, ...extra },
          input: JSON.stringify({ cwd: from, hook_event_name: "PostToolUse", tool_name, tool_input: {} }),
        });
        assert.ifError(error);
        return { status, stdout, stderr };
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
    const result = spawnSync(join(root, "node_modules/.bin/whyline"), ["check"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1, result.stderr);
    const { rule, id, message, fix } = JSON.parse(result.stdout.split("\n")[0]);
    assert.equal(rule, "REQ-nwaz");
    for (const { run, tools } of agents) {
      for (const tool of tools) {
        const { status, stdout, stderr } = run(tool, nested);
        assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
        const response = JSON.parse(stdout);
        const { additionalContext } = response.hookSpecificOutput;
        assert.deepEqual(response, { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } });
        for (const part of [rule, id, message, fix]) assert.ok(additionalContext.includes(part), stdout);
      }
    }
    writeFileSync(project, ledger(`error("${"x".repeat(10_000)}")`));
    for (const { run } of agents) {
      const { status, stdout, stderr } = run();
      assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
      assert.ok(JSON.parse(stdout).hookSpecificOutput.additionalContext.includes("mise exec -- ./node_modules/.bin/whyline check"));
    }
    execFileSync("git", ["branch", "-m", "topic"], { cwd: root });
    for (const { run } of agents) {
      const { status, stdout, stderr } = run();
      assert.deepEqual({ status, stdout }, { status: 1, stdout: "" });
      assert.match(stderr, /cannot evaluate: git base not found/);
    }
  });
});
