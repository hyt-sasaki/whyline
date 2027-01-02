// SPEC-p8th: when the project chose rules that cannot be evaluated, whyline guard does not block. It tells the agent
// every time, and whyline check returns "cannot evaluate" (SPEC-fk92's exit code 2).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hookAnswer } from "../dev/modules/external/agent-hooks.ts";
import { check, pathWithoutCue } from "../test-support/run.ts";
import { chosen, guard, product, type Answer } from "./shell.ts";

const git = (cwd: string, ...args: string[]) => {
  const run = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
};

function notified({ status, stdout, stderr }: Answer, label: string) {
  assert.equal(status, 0, `${label}\n${stderr}`);
  assert.notEqual(stdout, "", `${label}: the agent should be told`);
  const { hookEventName, additionalContext, ...rest } = hookAnswer(stdout).hookSpecificOutput;
  // No decision at all: Codex runs the command on "ask", and "allow" would skip the user's own prompt.
  assert.deepEqual({ hookEventName, rest }, { hookEventName: "PreToolUse", rest: {} }, label);
  assert.ok(typeof additionalContext === "string" && additionalContext.trim() !== "", label);
}

test("選んだルールを評価できないときは、止めずに毎回知らせ、whyline check は評価できないを返す", async (t) => {
  const command = "git reset --hard";
  const rules = { "shell.rego": chosen("git_reset_hard") };
  const good = product(t, rules);
  assert.equal(check(good).status, 0); // 対：評価できれば通る

  // OPA is missing. The second call is told as well.
  const withoutOpa = { PATH: pathWithoutCue("cue") };
  for (const label of ["no opa", "no opa, again"]) notified(await guard(good, command, withoutOpa), label);
  assert.equal(check(good, withoutOpa).status, 2);

  // The rules are broken: a syntax error, and a deny of another type.
  for (const [label, body] of Object.entries({
    syntax: "package policy\n\ndeny contains {",
    "not a set": "package policy\n\ndeny := true\n",
  })) {
    const broken = product(t, { "shell.rego": body });
    notified(await guard(broken, command), label);
    const run = check(broken);
    assert.equal(run.status, 2, `${label}\n${run.stderr}`);
    assert.ok(!run.lines.some((line) => /"verdict"\s*:\s*"violation"/.test(line)), label);
  }

  // whyline check looks at the working tree, so mistakes are found before they reach the base. To OPA a rule that the kit does not
  // ship is just undefined: it would deny nothing and say nothing.
  writeFileSync(join(good, "policy/shell.rego"), chosen("git_reset_hrad"));
  assert.equal(check(good).status, 2);

  // No base: chosen rules cannot be read. A project without rules is not told.
  for (const [policy, told] of [[rules, true], [{}, false]] as const) {
    const lost = product(t, policy);
    git(lost, "switch", "-qc", "work");
    git(lost, "update-ref", "-d", "refs/remotes/origin/main");
    git(lost, "branch", "-qD", "main");
    const answer = await guard(lost, command);
    if (told) notified(answer, "no base");
    else assert.deepEqual({ status: answer.status, stdout: answer.stdout }, { status: 0, stdout: "" }, answer.stderr);
  }
});
