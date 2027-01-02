import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { workingFolder } from "../../src/external/agent-hook.ts";
import { checkPolicy } from "../../src/external/opa.ts";
import { hookAnswer } from "../modules/external/agent-hooks.ts";

const tools = join(import.meta.dirname, "../../src/tools");

// A project below the top of its repository, with its rule and the rule's values in separate files.
test("コマンドのルールは、check も guard も policy/ の同じファイルから読み、読めないものがあれば知らせる", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "whyline-policy-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, "app");
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: app });
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(app, path)), { recursive: true });
    writeFileSync(join(app, path), text);
  };
  const commit = () => {
    git("add", "-A");
    git("commit", "-qm", "x");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
  };
  const run = (tool: string, input?: unknown) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(tools, tool)], { cwd: app, encoding: "utf8", input: JSON.stringify(input) });
    return { status, stdout, stderr };
  };
  // whyline check のうち、ルールを評価する所だけを、プロセスを増やさずに動かす。
  const evaluate = async (...files: string[]) => {
    const original = process.cwd();
    process.chdir(app);
    try {
      await checkPolicy(files);
    } finally {
      process.chdir(original);
    }
  };
  const guard = (command: string, cwd: unknown = app) => {
    const { status, stdout } = run("guard.ts", { cwd, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });
    assert.equal(status, 0, stdout);
    return stdout ? hookAnswer(stdout).hookSpecificOutput : undefined;
  };

  put("ledger/paths.cue", 'package ledger\npaths: {"policy/": "check", "ledger/": "contract", "words.json": "free"}\n');
  put("policy/shell.rego", 'package policy\n\ndeny contains data.words[c.argv[0]] if some c in input.commands\n\ndeny contains "末尾" if input.commands[_].argv[0] == data.more.last\n');
  put("policy/data.json", '{"words":{"deploy":"出荷は止めます"}}');
  put("policy/more/data.yml", "last: tail\n");
  mkdirSync(app, { recursive: true });
  execFileSync("git", ["init", "-qb", "main"], { cwd: root });
  commit();
  await evaluate("policy/data.json", "policy/more/data.yml");
  assert.equal(guard("deploy && tail")?.permissionDecisionReason, "出荷は止めます\n末尾");

  // A rule can read cwd, so a call without it is never judged in silence.
  for (const cwd of [undefined, null, ""]) assert.throws(() => workingFolder(cwd), /cwd がありません。/, String(cwd));
  assert.match(guard("make", 5)?.additionalContext ?? "", /cwd がありません。$/);

  // OPA reads only these names from a committed folder.
  renameSync(join(app, "policy/data.json"), join(app, "policy/words.json"));
  await assert.rejects(evaluate("policy/words.json", "policy/more/data.yml"), /data\.words が見つかりません。policy\/words\.json は読まないので/);
  // ない値を条件にするルール（not data.x）もあるので、読まないファイルがなければ、見つからなくても止めない。
  await evaluate("policy/more/data.yml", "policy/shell.rego");

  renameSync(join(app, "policy/words.json"), join(app, "words.json"));
  symlinkSync("../words.json", join(app, "policy/data.json"));
  commit();
  const linked = run("check.ts");
  assert.equal(linked.status, 2);
  assert.match(linked.stderr, /policy\/data\.json は、リンクか/);
  assert.match(guard("make")?.additionalContext ?? "", /policy\/data\.json は、リンクか/);

  // No policy/ means no rules, so nothing is said even about a broken call.
  rmSync(join(app, "policy"), { recursive: true });
  commit();
  assert.equal(guard("make", null), undefined);
});
