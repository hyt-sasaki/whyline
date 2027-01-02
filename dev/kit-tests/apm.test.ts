import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative } from "node:path";
import { after, test, type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { nodePermissions } from "../../src/kernel/permissions.ts";
import { meta as guard } from "../../src/tools/guard.ts";
import { hookAnswer, hookGroups } from "../modules/external/agent-hooks.ts";
import { sandbox } from "../tasks/kit/sandbox.ts";
import { openInput } from "./hook-input.ts";
import { moveToMise } from "./mise-kit.ts";

const kit = join(import.meta.dirname, "../..");
const source = join(kit, "apm");
const targets = [".claude/skills", ".agents/skills"];

// Even when invoked by a Git hook, only use the temporary repositories.
for (const name of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).trim().split("\n")) {
  delete process.env[name];
}
// 利用者の手元の手順を確かめるので、CI で動かしても手元と同じにする。
// CI があると apm install はファイルを置き直さず、MISE_LOCKED があると mise は mise.lock にないツールを入れない。
// CHECK_BASE は whyline 自身の差分の比較元で、一時のリポジトリにはないコミットを指す。
delete process.env.CI;
delete process.env.CHECK_BASE;
delete process.env.MISE_LOCKED;
// 雛形の mise.toml は、まだ公開していないバージョンを指す。mise に取りに行かせず、PATH に置いた whyline を使う。
process.env.MISE_DISABLE_TOOLS = "github:hyt-sasaki/whyline";

function consumer(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-apm-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "consumer");
  execFileSync("git", ["init", "-q", cwd]);
  return cwd;
}

function apm(cwd: string, args: string[], env = {}) {
  const dir = dirname(cwd);
  const result = spawnSync("apm", args, {
    cwd, encoding: "utf8", timeout: 30_000,
    env: { ...process.env, HOME: dir, APM_HOME: join(dir, "apm-home"), ...env },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `apm ${args.join(" ")} failed:\n${result.stdout}${result.stderr}`);
}

// APM で入れるのは 1 回だけにし、各テストは入れたあとのファイルを写して使う。
const base = mkdtempSync(join(tmpdir(), "whyline-apm-base-"));
after(() => rmSync(base, { recursive: true, force: true }));
const installed = join(base, "consumer");
function installSkills(cwd: string) {
  if (!existsSync(installed)) {
    execFileSync("git", ["init", "-q", installed]);
    apm(installed, ["install", source, "--target", "claude,codex"]);
  }
  cpSync(installed, cwd, { recursive: true, filter: path => path !== join(installed, ".git") });
}

test("apm/ を APM で入れると、Claude Code と Codex の両方に、whyline のスキル 8 つだけが、配る元と同じ中身で入る", (t) => {
  const cwd = consumer(t);
  installSkills(cwd);

  const names = execFileSync("cue", ["export", "apm.lock.yaml", "-e", "[for dep in dependencies {dep.name}]"], {
    cwd, encoding: "utf8",
  });
  assert.deepEqual(JSON.parse(names), ["whyline"], "apm.lock.yaml must contain only the whyline dependency");

  const skills = ["whyline-change", "whyline-characteristics", "whyline-check", "whyline-decide", "whyline-explainer", "whyline-inconsistency", "whyline-start", "whyline-upstream"];
  // 手順書だけでなく、スキルが動かすファイルも入る。
  const filesIn = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => relative(dir, join(entry.parentPath, entry.name))).sort();
  const files = filesIn(join(source, ".apm/skills"));
  for (const path of targets) {
    assert.deepEqual(readdirSync(join(cwd, path)).sort(), skills, `unexpected skills in ${path}`);
    for (const file of files) {
      assert.equal(readFileSync(join(cwd, path, file), "utf8"), readFileSync(join(source, ".apm/skills", file), "utf8"), `wrong ${file} in ${path}`);
    }
    assert.deepEqual(filesIn(join(cwd, path)), files, `unexpected files in ${path}`);
  }
});

// 導入手順 8 を動かすのも 1 回だけにする。
const withPromises = join(base, "with-promises");
function followStep8(cwd: string) {
  const step = readFileSync(join(source, ".apm/skills/whyline-start/SKILL.md"), "utf8").split("\n8. ")[1].split("\n9. ")[0];
  const block = (language: string) => step.match(new RegExp("^ {3}```" + language + "\\n([^]*?)^ {3}```$", "m"))?.[1].replace(/^ {3}/gm, "")
    ?? assert.fail(`手順 8 に ${language} の例がない`);
  // 説明の文には頼らず、コードの書式で書かれた行、パス、コマンドだけを読む。
  const codes = [...step.matchAll(/`([^`\n]+)`/g)].map(m => m[1]);
  const importLine = codes.find(code => code.startsWith("@")) ?? assert.fail("手順 8 に CLAUDE.md へ足す行がない");
  const rule = codes.find(code => code.startsWith(".claude/")) ?? assert.fail("手順 8 に、なくなるはずのファイルがない");
  const [first, second, upgrade, ...others] = codes.flatMap(code => code.match(/^(?:mise exec -- )?apm (.+)$/)?.[1] ?? []);
  assert.deepEqual(others, [], "手順 8 に apm のコマンドが増えたら、ここでも動かす");
  if (!existsSync(withPromises)) {
    installSkills(withPromises);
    assert.ok(existsSync(join(withPromises, rule)), "APM が置く場所が変わったら、手順 8 のパスも直す");
    appendFileSync(join(withPromises, "apm.yml"), block("yaml"));
    writeFileSync(join(withPromises, "AGENTS.md"), `前の文\n${block("markdown")}後の文\n`);
    writeFileSync(join(withPromises, "CLAUDE.md"), importLine + "\n");
    for (const command of [first, second]) apm(withPromises, [command]);
  }
  cpSync(withPromises, cwd, { recursive: true });
  return { importLine, rule, first, second, upgrade };
}

test("導入手順 8 のとおりに動かすと、約束の文が AGENTS.md に入り、版を上げると替わり、利用者の文は残る", (t) => {
  const cwd = consumer(t);
  const promises = ".apm/instructions/whyline.instructions.md";
  const { importLine, rule, first, second, upgrade } = followStep8(cwd);
  const read = (path: string) => readFileSync(join(cwd, path), "utf8");
  const check = (kit: string) => {
    const agents = read("AGENTS.md");
    assert.ok(agents.includes(readFileSync(join(kit, promises), "utf8").trim()));
    assert.match(agents, /^前の文\n[^]*\n後の文\n$/);
    assert.equal(read("CLAUDE.md"), importLine + "\n");
    assert.ok(!existsSync(join(cwd, rule)), "同じ文を 2 か所に置かない");
  };
  check(source);

  // apm.yml のタグを上げる代わりに、文の違う別のフォルダーを指す。
  const next = join(dirname(cwd), "apm");
  cpSync(source, next, { recursive: true });
  writeFileSync(join(next, promises), "- 新しい版の約束\n");
  const manifest = read("apm.yml");
  assert.ok(manifest.includes(source));
  writeFileSync(join(cwd, "apm.yml"), manifest.replace(source, next));
  for (const command of [upgrade, first, second]) apm(cwd, [command]);
  check(next);
  assert.doesNotMatch(read("AGENTS.md"), /whyline route/);
});

test("両方のエージェントに入れたリポジトリを CI でクローンし、サンプルのコメントにあるコマンドを動かすと、変わるファイルを残さずに配布物が入る", (t) => {
  const cwd = consumer(t);
  followStep8(cwd);
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd, encoding: "utf8" });
  git(cwd, "add", "-A");
  git(cwd, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "whyline");
  const clone = join(dirname(cwd), "clone");
  git(cwd, "clone", "-q", "--no-local", cwd, clone);

  const sample = readFileSync(join(source, "config/layers/example.test.ts"), "utf8");
  const command = sample.match(/^\/\/ .*CI でも、検査の前に (?:mise exec -- )?apm (.+) を実行/m)?.[1] ?? assert.fail("サンプルのコメントに、CI で動かすコマンドがない");
  apm(clone, command.split(" "), { CI: "true" });
  assert.ok(existsSync(join(clone, "apm_modules")));
  assert.equal(git(clone, "status", "--porcelain"), "");
});

test("whyline-start の手順のとおりに導入すると ESM に切り替わり、新しく clone して npm ci したあとも、import.meta を使う実装待ちのテストまで検査が通る", async (t) => {
  const cwd = consumer(t);
  execFileSync("git", ["branch", "-m", "main"], { cwd });
  const dir = dirname(cwd);
  function commit(message: string) {
    execFileSync("git", ["add", "-A"], { cwd });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid",
      "-c", "commit.gpgsign=false", "commit", "-qm", message], { cwd });
  }
  writeFileSync(join(cwd, "package.json"), '{"type":"commonjs"}\n');
  installSkills(cwd);
  const skill = readFileSync(join(cwd, ".agents/skills/whyline-start/SKILL.md"), "utf8");
  const step = (n: number) => skill.split(`\n${n}. `)[1]?.split(`\n${n + 1}. `)[0] ?? assert.fail(`missing step ${n}`);

  // 手順 5 と 6 の npm は、書いてあるとおりに動かす。
  const npm = (cwd: string, args: string) => promisify(execFile)("npm", [...args.split(" "), "--no-audit", "--no-fund"], { cwd, timeout: 90_000 });
  const documented = (text: string) => text.match(/`mise exec node@24 -- npm ([^`<]+)`/)?.[1] ?? assert.fail("missing npm command: " + text);
  await npm(cwd, documented(step(5)));
  await npm(cwd, documented(step(6)));
  assert.equal((JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as { type?: string }).type, "module");

  // 手順 7 の入れ方は、雛形の mise.toml と同じ指定でなければならない。公開したファイルの代わりに、手元の CLI を使う。
  const template = readFileSync(join(kit, "src/template/mise.toml"), "utf8");
  const since = template.match(/^"github:hyt-sasaki\/whyline" = .*attestations_since = "([^"]+)"/m)?.[1];
  assert.ok(step(7).includes(`mise exec node@24 "github:hyt-sasaki/whyline[attestations_since=${since}]@<バージョン>" -- whyline init\n`), step(7));
  const bin = mkdtempSync(join(dir, "bin-"));
  writeFileSync(join(bin, "whyline"), `#!/bin/sh\nexec "${process.execPath}" "${join(kit, "src/main.ts")}" "$@"\n`, { mode: 0o755 });
  execFileSync(join(bin, "whyline"), ["init"], { cwd });
  appendFileSync(join(cwd, ".gitignore"), "\nnode_modules/\n");
  commit("whyline init");

  const example = step(10).match(/```cue\n([\s\S]+?)```/)?.[1] ?? assert.fail("missing CUE example in step 10");
  const project = join(cwd, "ledger/project.cue");
  writeFileSync(project, example);
  const report = spawnSync(join(bin, "whyline"), ["check"], { cwd, encoding: "utf8" });
  assert.ifError(report.error);
  assert.equal(report.status, 0, report.stdout + report.stderr);
  assert.equal((JSON.parse(report.stdout) as { violations: number }).violations, 0);
  const { nodes, paths } = JSON.parse(
    execFileSync("cue", ["export", "ledger/project.cue", "ledger/paths.cue"], { cwd, encoding: "utf8" }),
  ) as { nodes: Record<string, { kind: string; verify?: string }>; paths: Record<string, string> };
  assert.equal(paths[".npmrc"], undefined, "no step creates .npmrc");
  assert.deepEqual(Object.values(nodes).map((node) => node.kind).sort(), ["Decision", "Goal", "Group", "Req"]);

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
  commit("example");

  const clone = join(dir, "elsewhere/clone");
  execFileSync("git", ["clone", "-q", "--no-local", cwd, clone]);
  await npm(clone, "ci --prefer-offline");
  const check = spawnSync("mise", ["run", "check"], {
    cwd: clone, env: { ...process.env, PATH: [bin, process.env.PATH].join(delimiter), MISE_TRUSTED_CONFIG_PATHS: clone }, timeout: 60_000, encoding: "utf8",
  });
  assert.ifError(check.error);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, new RegExp(`"verdict":"pending","id":"${req}".*add a memo`));
});

test("配布物を入れただけのときは検査側と実装側が混ざる編集だけを止め、policy/ を置くと、選んだコマンドも止める", () => {
  sandbox((root) => {
    using cli = moveToMise(root);
    installSkills(root);
    appendFileSync(join(root, ".gitignore"), "\nnode_modules/\n");
    const git = (...args: string[]) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: root });
    const commit = () => git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
    git("add", "-A");
    commit();
    const read = (file: string) => readFileSync(join(root, file), "utf8");
    const env = { ...process.env, PATH: [cli.bin, process.env.PATH].join(delimiter), MISE_TRUSTED_CONFIG_PATHS: root };
    assert.equal(existsSync(join(root, "policy")), false);
    for (const file of ["mise.toml", "mise.lock"]) assert.doesNotMatch(read(file), /open-policy-agent/);
    function check() {
      const result = spawnSync("mise", ["run", "check"], { cwd: root, env, encoding: "utf8", timeout: 60_000 });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return result.stdout + result.stderr;
    }
    assert.match(check(), /コマンドのルール（policy\/）：なし/);

    // Run the installed commands from below the root. Shell examples are hook input only.
    const cwd = join(root, "src");
    mkdirSync(cwd);
    writeFileSync(join(cwd, "work.ts"), "// implementation\n");
    // Each Node process reports once. The installed hooks must start just the restricted guard.
    const spy = join(root, ".git", "guard-argv.mjs");
    writeFileSync(spy, "console.error(JSON.stringify(process.execArgv));\n");
    const flags = nodePermissions(guard.category, [realpathSync(root), realpathSync(cli.root)]);
    const report = JSON.stringify(flags) + "\n";
    const NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --import=${pathToFileURL(spy).href}`;
    // A system Node earlier on PATH may not understand the project's permission flags.
    const system = join(root, ".git", "bin");
    mkdirSync(system);
    writeFileSync(join(system, "node"), `#!/bin/sh
for arg do [ "$arg" != --permission ] || exit 9; done
exec "$REAL_NODE" "$@"
`, { mode: 0o755 });
    const PATH = [system, env.PATH].join(delimiter);
    const patch = (file: string) => ({ command: `*** Begin Patch\n*** Add File: ${file}\n+x\n*** End Patch` });
    function hook(file: string) {
      const script = join(root, dirname(file), "hooks/apm/guard.sh");
      const CLAUDE_PROJECT_DIR = file.startsWith(".claude/") ? root : undefined;
      // Copying the flags would also pass the runtime check until a category changes.
      assert.doesNotMatch(read(file) + readFileSync(script, "utf8"), /--permission|--allow-/);
      assert.equal(hookGroups(join(root, file), "SessionStart").length, 1, file);
      const groups = hookGroups(join(root, file), "PreToolUse");
      function run(tool_name: string, tool_input: Record<string, string> | string, from = cwd) {
        const matches = groups.filter(({ matcher = "" }) => new RegExp(matcher).test(tool_name));
        const commands = matches.flatMap((group) => group.hooks);
        assert.equal(commands.length, 1, file + " " + tool_name);
        if (tool_name === "Bash") assert.equal(matches[0].matcher, "^Bash$");
        using input = openInput(typeof tool_input === "string" ? tool_input
          : JSON.stringify({ cwd: from, hook_event_name: "PreToolUse", tool_name, tool_input }));
        const { stdout, stderr, status, error } = spawnSync("sh", ["-c", commands[0].command], {
          cwd: from, env: { ...env, CLAUDE_PROJECT_DIR, NODE_OPTIONS, PATH, REAL_NODE: process.execPath },
          encoding: "utf8", timeout: 10_000, stdio: [input.fd, "pipe", "pipe"],
        });
        assert.ifError(error);
        return { stdout, status, stderr };
      }
      // Switching to a branch without the script must not block every edit.
      renameSync(script, script + ".saved");
      const missing = CLAUDE_PROJECT_DIR ? run("Edit", { file_path: "more.ts" }) : run("apply_patch", patch("more.ts"));
      renameSync(script + ".saved", script);
      assert.equal(missing.status, 1, missing.stderr);
      assert.equal(missing.stdout, "");
      assert.match(missing.stderr, /guard\.sh/);
      // Unreadable input must leave the user free to fix the project (exit 2 would block).
      const invalid = run("Bash", "not JSON");
      assert.equal(invalid.status, 1, invalid.stderr);
      assert.equal(invalid.stdout, "");
      assert.ok(invalid.stderr.startsWith(report), invalid.stderr);
      assert.match(invalid.stderr.slice(report.length), /^whyline guard: .+\n$/);
      return (tool_name: string, tool_input: Record<string, string>, from = cwd) => {
        const { stdout, status, stderr } = run(tool_name, tool_input, from);
        assert.equal(status, 0, stderr);
        assert.equal(stderr, report, file + " " + tool_name);
        if (!stdout) return "";
        const output = hookAnswer(stdout).hookSpecificOutput;
        assert.equal(output.hookEventName, "PreToolUse", stdout);
        assert.equal(output.permissionDecision, "deny", stdout);
        return output.permissionDecisionReason || assert.fail(stdout);
      };
    }
    const claude = hook(".claude/settings.json");
    const codex = hook(".codex/hooks.json");
    const path = "../policy/shell.rego";
    assert.equal(claude("Write", { file_path: "more.ts" }), "");
    for (const name of ["Edit", "Write"]) assert.match(claude(name, { file_path: path }), /policy\/shell.rego/);
    assert.match(claude("NotebookEdit", { notebook_path: path }), /policy\/shell.rego/);
    assert.match(codex("apply_patch", patch(path)), /policy\/shell.rego/);
    const reset = { command: "git reset --hard HEAD~1" };
    for (const run of [claude, codex]) assert.equal(run("Bash", reset), "");

    const skill = read(".agents/skills/whyline-start/SKILL.md");
    const example = skill.match(/```rego\n([\s\S]+?)```/)?.[1] ?? assert.fail("missing Rego example");
    const rows = (text: string) => text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
    assert.deepEqual(rows(example), rows(readFileSync(join(kit, "policy/shell.rego"), "utf8")));
    // Use the already installed patch version so the test doesn't need to fetch releases.
    const opa = "aqua:open-policy-agent/opa";
    const version = execFileSync("mise", ["current", opa], { cwd: kit, encoding: "utf8" }).trim();
    // mise use は mise.lock に全部のツールの行を書くので、公開していないバージョンの whyline があると止まる。
    writeFileSync(join(root, "mise.toml"), read("mise.toml").replace(/^"github:hyt-sasaki\/whyline" = .*\n/m, ""));
    execFileSync("mise", ["use", "--path", "mise.toml", `${opa}@${version}`], {
      cwd: root, env: { ...env, MISE_OFFLINE: "true" }, stdio: "pipe", timeout: 30_000,
    });
    for (const file of ["mise.toml", "mise.lock"]) assert.ok(read(file).includes(opa), file);
    mkdirSync(join(root, "policy"));
    const chosen = rows(example).filter((line) => !line.startsWith("deny") || line.endsWith(".git_reset_hard"));
    writeFileSync(join(root, "policy/shell.rego"), chosen.join("\n") + "\n");
    git("add", "policy", "mise.toml", "mise.lock");
    commit();
    assert.doesNotMatch(check(), /コマンドのルール（policy\/）：なし/);
    // Like a submodule, the nested repository has a .git file. Git passes
    // its separate GIT_DIR to the alias, but the hook belongs to the parent.
    const nested = join(root, "vendor");
    git("init", "-q", "--separate-git-dir", join(root, ".git", "vendor"), nested);
    assert.match(claude("Edit", { file_path: "../rules/example.rego" }, nested), /rules\/example.rego/);
    assert.match(codex("apply_patch", patch("../rules/example.rego"), nested), /rules\/example.rego/);
    assert.equal(claude("Edit", { file_path: "../src/more.ts" }, nested), "");
    assert.equal(codex("apply_patch", patch("../src/more.ts"), nested), "");
    for (const run of [claude, codex]) {
      for (const from of [cwd, nested]) {
        assert.match(run("Bash", reset, from), /git reset --hard/);
        assert.equal(run("Bash", { command: "git clean -fd" }, from), "");
      }
    }

    // Claude Code keeps calling the original checkout's script after it enters a worktree.
    // A project in a subfolder keeps its place. One worktree is inside the project, and the other is next to it.
    const app = join(root, "app");
    cpSync(join(root, ".claude/hooks"), join(app, ".claude/hooks"), { recursive: true });
    for (const dir of [root, app]) {
      mkdirSync(join(dir, "policy"), { recursive: true });
      writeFileSync(join(dir, "policy/shell.rego"), rows(example).join("\n") + "\n");
    }
    git("add", "policy", "app");
    commit();
    function from(project: string, cwd: string, event: "PreToolUse" | "PostToolUse", tool_name: string, tool_input: object) {
      const group = hookGroups(join(root, ".claude/settings.json"), event).find(({ matcher = "" }) => new RegExp(matcher).test(tool_name));
      assert.ok(group, event + " " + tool_name);
      const { status, stdout, stderr, error } = spawnSync("sh", ["-c", group.hooks[0].command], {
        cwd, env: { ...env, CLAUDE_PROJECT_DIR: project }, encoding: "utf8", timeout: 10_000,
        input: JSON.stringify({ cwd, hook_event_name: event, tool_name, tool_input }),
      });
      assert.ifError(error);
      assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
      return stdout;
    }
    const bare = join(root, ".claude/worktrees/task");
    const ready = root + "-task";
    try {
      for (const worktree of [bare, ready]) {
        git("worktree", "add", "-q", "--detach", worktree);
        mkdirSync(join(worktree, "src"));
        writeFileSync(join(worktree, "src/work.ts"), "// implementation\n");
      }
      const inner = join(bare, "vendor");
      git("init", "-q", "--separate-git-dir", join(root, ".git", "inner"), inner);
      const edited = /"deny".*rules\/example\.rego/;
      assert.match(from(root, inner, "PreToolUse", "Edit", { file_path: "../rules/example.rego" }), edited);
      assert.match(from(root, ready, "PreToolUse", "Edit", { file_path: "rules/example.rego" }), edited);
      // An absolute path reaches another worktree from a session in the original checkout.
      assert.match(from(root, cwd, "PreToolUse", "Edit", { file_path: join(ready, "rules/example.rego") }), edited);
      const removed = /"deny".*rm -rf/;
      assert.match(from(root, bare, "PreToolUse", "Bash", { command: `rm -rf ${cwd}` }), removed);
      assert.equal(from(root, ready, "PreToolUse", "Bash", { command: "rm -rf ./src" }), "");
      assert.match(from(app, join(bare, "app"), "PreToolUse", "Bash", { command: "rm -rf ../src" }), removed);
      assert.equal(from(app, join(bare, "app"), "PreToolUse", "Bash", { command: "rm -rf ./src" }), "");
      writeFileSync(join(bare, "ledger/project.cue"), "package ledger\nnodes: \"REQ-0001\": kind: \"Goal\"\n");
      assert.match(from(root, bare, "PostToolUse", "Edit", {}), /whyline check で違反が/);
    } finally {
      rmSync(ready, { recursive: true, force: true });
    }
  });
});

test("whyline init のあとに入れたスキルは、導入先で使えるコマンドだけを案内する", (t) => {
  const cwd = consumer(t);
  execFileSync(process.execPath, [join(kit, "src/main.ts"), "init"], { cwd });
  installSkills(cwd);

  const trusted = [cwd, process.env.MISE_TRUSTED_CONFIG_PATHS].filter(Boolean).join(delimiter);
  for (const path of targets) {
    const check = spawnSync(process.execPath, [join(kit, "dev/tasks/agents/skill-commands.ts"), path], {
      cwd, encoding: "utf8", timeout: 60_000,
      env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: trusted },
    });
    assert.ifError(check.error);
    assert.equal(check.status, 0, check.stdout + check.stderr);
  }
});
