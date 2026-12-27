// REQ-hq6t: whyline guard denies a shell command that the project's own rules deny, before it runs.
// The rules are Rego files in policy/ on the PR base. What the kit recommends is REQ-b8mt, the input is REQ-k602, and
// rules that cannot be evaluated are REQ-p8th.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { KIT, check, kitCopy, pathWithoutCue } from "./run.ts";
import { guard, product, reason } from "./shell.ts";

const deny = (program: string, message: string) => `package policy

deny contains "${message}" if {
	some command in input.commands
	command.argv[0] == "${program}"
}
`;

test("whyline guard は、基点の policy/ が拒否するコマンドを、理由を付けて拒否する", async (t) => {
  const dir = product(t, { "deploy.rego": deny("deploy", "本番には出せません"), "team/late.rego": deny("deploy", "金曜は出せません") });
  const silent = async (cwd: string, command: string, env = {}) => assert.deepEqual(await guard(cwd, command, env), { status: 0, stdout: "", stderr: "" }, command);

  // Every rule that denies gives its reason, from any file and from a subdirectory of the repository.
  mkdirSync(join(dir, "src"));
  for (const cwd of [dir, join(dir, "src")]) {
    const said = reason(await guard(cwd, "timeout 5 deploy --prod"), cwd) ?? assert.fail("should be denied");
    assert.ok(said.includes("本番には出せません") && said.includes("金曜は出せません"), said);
  }
  await silent(dir, "ls");

  // The rules come from the base: removing or adding them in the working tree changes nothing yet.
  rmSync(join(dir, "policy"), { recursive: true });
  assert.notEqual(reason(await guard(dir, "deploy"), "removed locally"), undefined);
  mkdirSync(join(dir, "policy"));
  writeFileSync(join(dir, "policy/new.rego"), deny("ls", "x"));
  await silent(dir, "ls");

  // Nothing chosen: nothing is denied, OPA is not needed, and whyline check says so without failing.
  const none = product(t, {});
  await silent(none, "git reset --hard", { PATH: pathWithoutCue("cue") });
  for (const [repo, expected] of [[none, true], [product(t, { "deploy.rego": deny("deploy", "x") }), false]] as const) {
    const run = check(repo);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stderr.includes("コマンドの決まり：なし"), expected, run.stderr);
  }
});

// The kit's own repository chose rules too. Run its real hook commands: a wrong matcher or a missing permission
// would let every command through without a word.
test("このリポジトリの 2 つのエージェントのフックが、選んだ決まりで Bash のコマンドを拒否する", (t) => {
  const kit = kitCopy(t);
  for (const settings of [".claude/settings.json", ".codex/hooks.json"]) {
    const groups: { matcher: string; hooks: { command: string }[] }[] =
      JSON.parse(readFileSync(join(KIT, settings), "utf8")).hooks.PreToolUse;
    const commands = groups.filter(({ matcher }) => new RegExp(matcher).test("Bash")).flatMap(({ hooks }) => hooks);
    assert.equal(commands.length, 1, settings);
    const run = (command: string) => {
      const { status, stdout, stderr } = spawnSync("sh", ["-c", commands[0].command], {
        cwd: join(kit, "src"), encoding: "utf8", env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: kit },
        input: JSON.stringify({ cwd: join(kit, "src"), hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }),
      });
      assert.equal(stderr, "", `${settings} ${command}`);
      return reason({ status, stdout, stderr }, `${settings} ${command}`);
    };
    for (const command of ["git push --force", "git reset --hard HEAD~1", "git clean -fd", "rm -rf ../../other"]) {
      assert.notEqual(run(command), undefined, `${settings} should deny ${command}`);
    }
    assert.equal(run("rm -rf ../dist && git status"), undefined, settings);
  }
});
