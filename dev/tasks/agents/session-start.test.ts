import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, globSync, mkdirSync, mkdtempDisposableSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hookGroups } from "../../modules/external/agent-hooks.ts";

const kit = join(import.meta.dirname, "../../..");
const retry = "whyline の残りの計画を取得できませんでした。ルートで `mise exec -- node src/main.ts query roadmap` を試してください。";

for (const file of [".claude/settings.json", ".codex/hooks.json"]) {
  test(`作業を始めると、${file} の SessionStart が、残りの計画か、取得できなかったことの 1 文を AI に渡す`, () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-session-"));
    const root = temp.path;
    const env: NodeJS.ProcessEnv = { ...process.env, MISE_TRUSTED_CONFIG_PATHS: root };
    for (const name of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).trim().split("\n")) {
      delete env[name];
    }
    execFileSync("git", ["init", "-q", root], { env });
    const cwd = join(root, "dev");
    mkdirSync(cwd);
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, "apm/.apm/hooks"), { recursive: true });
    for (const path of ["mise.toml", "mise.lock", ...globSync("apm/.apm/hooks/session-start.?[jt]s", { cwd: kit })]) {
      copyFileSync(join(kit, path), join(root, path));
    }
    const groups = hookGroups(join(kit, file), "SessionStart");
    assert.equal(groups.length, 1);
    assert.equal(groups[0].hooks.length, 1);
    const { command, timeout = 0, type } = groups[0].hooks[0];
    assert.equal(type, "command");
    assert.equal(timeout, 5);
    function run(extra: NodeJS.ProcessEnv = {}) {
      const result = spawnSync("/bin/sh", ["-c", command], {
        cwd, env: { ...env, ...extra }, encoding: "utf8", timeout: timeout * 1000,
        input: JSON.stringify({ cwd, hook_event_name: "SessionStart", source: "startup" }),
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, "");
      return result.stdout;
    }
    function check(query: string, additionalContext: string) {
      // Keep the real hook and its five-second deadline, controlling only the CLI response.
      writeFileSync(join(root, "src/main.ts"), `
        import assert from "node:assert/strict";
        assert.deepEqual(process.argv.slice(2), ["query", "roadmap"]);
        ${query}
      `);
      assert.deepEqual(JSON.parse(run()), { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } });
    }

    writeFileSync(join(root, "src/main.ts"), 'console.log("partial"); console.error("invalid ledger"); process.exitCode = 2;');
    assert.equal(run(), retry + "\n");
    const rows = '{"next":"start","id":"GOAL-0001"}\n{"next":"revisit","id":"DEC-0001"}\n';
    check(`console.error("note"); process.stdout.write(${JSON.stringify(rows)});`, "whyline query roadmap の出力:\nnote\n" + rows);

    // Use real mise with no installed tools and no system Node.js to fall back to.
    const bin = join(root, "bin");
    mkdirSync(bin);
    for (const name of ["git", "mise"]) {
      symlinkSync(execFileSync("sh", ["-c", "command -v " + name], { encoding: "utf8" }).trim(), join(bin, name));
    }
    assert.equal(run({ PATH: bin, MISE_DATA_DIR: join(root, "empty"), MISE_INSTALLS_DIR: join(root, "empty/installs") }), retry + "\n");
  });
}
