// REQ-x7kd: after an agent edits a file, a PostToolUse hook runs `whyline check` and hands the violations back.
// Both agents read hookSpecificOutput.additionalContext from stdout on exit 0. Exit 2 and decision "block" are the
// ways to push back on a tool call, so the hook uses neither: the edit has already happened, and this only informs.
// The test runs the hook commands of the kit's own repository. How they reach `whyline check` is up to them.
// AGENTS.md tells agents without hooks to do the same by hand. That sentence is checked in review.
// One test on purpose: while REQ-x7kd is pending, every pending test must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { AGENTS, hooksFor, runHook } from "./edit-hook.ts";
import { check, kitCopy, ledger, pathWithoutCue, violations, which } from "./run.ts";

// Claude Code moves a longer additionalContext to a file and shows only its beginning.
const LIMIT_CHARS = 10_000;

test("the PostToolUse hooks return the violations and their fixes after an edit, and never block it", (t) => {
  // The kit has pending requirements of its own, so a clean copy also shows that pending findings are not violations.
  const kit = kitCopy(t);
  const broken = join(kit, "ledger/broken.cue");
  const run = (command: string, tool: string, env?: { PATH?: string }) => runHook(kit, command, tool, "ledger/broken.cue", env);
  const informed = (command: string, tool: string, env?: { PATH?: string }): string => {
    const { status, stdout, stderr } = run(command, tool, env);
    assert.deepEqual({ status, stderr }, { status: 0, stderr: "" }, tool);
    assert.notEqual(stdout, "", `${tool} should return the violations`);
    const { hookSpecificOutput: { hookEventName, additionalContext, ...inner }, ...outer } = JSON.parse(stdout);
    assert.deepEqual({ hookEventName, inner, outer }, { hookEventName: "PostToolUse", inner: {}, outer: {} }, tool);
    assert.ok(additionalContext.length <= LIMIT_CHARS, `${tool}: ${additionalContext.length} characters`);
    return additionalContext;
  };
  // A shell without mise activation, as hooks often have: mise is there, but node and cue are not.
  const bare = pathWithoutCue();
  t.after(() => rmSync(bare, { recursive: true, force: true }));
  for (const name of ["mise", "sh", "readlink"]) {
    const path = which(name);
    assert.ok(path, `${name} is not on PATH`);
    symlinkSync(path, join(bare, name));
  }

  // The slower cases use one tool of each agent.
  const calls = AGENTS.flatMap(({ settings, edits, others }) => {
    for (const tool of others) assert.deepEqual(hooksFor(settings, tool), [], `${settings} should not run a check after ${tool}`);
    return edits.map((tool, i) => {
      const commands = hooksFor(settings, tool);
      assert.equal(commands.length, 1, `${settings} should have one PostToolUse hook for ${tool}`);
      return { command: commands[0], tool, first: i === 0 };
    });
  });

  // Nothing to say: no output. acceptance/edit-hook-time.ts measures how long this takes, away from the other tests.
  for (const { command, tool } of calls) {
    assert.deepEqual(run(command, tool), { status: 0, stdout: "", stderr: "" }, `${tool} on a clean ledger`);
  }

  // A rule violation, and a file that does not match the schema.
  const dangling = (id: string) => `nodes: "${id}": {kind: "Req", goal: "GOAL-zzzz", statement: "s", verify: "manual", category: "function"}`;
  for (const body of [ledger(dangling("REQ-zzz0"), dangling("REQ-zzz1")), ledger(`nodes: "REQ-zzz0": {kind: "Req", goal: 1}`)]) {
    writeFileSync(broken, body);
    const findings = violations(check(kit, {}, kit));
    const expected = findings.filter(({ verdict }) => verdict === "violation");
    assert.ok(expected.length > 0, "the edit should break the ledger");
    for (const { command, tool, first } of calls) {
      for (const env of first ? [{}, { PATH: bare }] : [{}]) {
        const text = informed(command, tool, env);
        for (const { id, message, fix } of expected) {
          for (const part of [id, message, fix]) {
            assert.ok(text.includes(part) || text.includes(JSON.stringify(part).slice(1, -1)), `${tool} should return ${part}:\n${text}`);
          }
        }
        for (const { message, verdict } of findings) {
          if (verdict === "pending") assert.ok(!text.includes(message), `${tool} should leave out pending findings:\n${text}`);
        }
      }
    }
  }

  // Too many to return: some of them in full, and how many there are.
  const ids = Array.from({ length: 200 }, (_, i) => `REQ-zz${"0123456789abcdefghjkmnpqrstvwxyz"[i >> 5]}${"0123456789abcdefghjkmnpqrstvwxyz"[i & 31]}`);
  writeFileSync(broken, ledger(...ids.map(dangling)));
  const many = violations(check(kit, {}, kit)).filter(({ verdict }) => verdict === "violation");
  assert.ok(JSON.stringify(many).length > LIMIT_CHARS);
  for (const { command, tool } of calls.filter(({ first }) => first)) {
    const text = informed(command, tool);
    assert.ok(many.some(({ message, fix }) => text.includes(message) && text.includes(fix)), text);
    assert.match(text, new RegExp(`\\b${many.length}\\b|${many.length} ?件`), `${tool} should say there are ${many.length}`);
  }
  rmSync(broken);

  // Cannot evaluate: say why to the person, and do not present it as a violation or block the agent.
  for (const ref of ["refs/remotes/origin/main", "refs/heads/main"]) {
    const { status, stderr } = spawnSync("git", ["update-ref", "-d", ref], { cwd: kit, encoding: "utf8" });
    assert.equal(status, 0, stderr);
  }
  for (const { command, tool } of calls.filter(({ first }) => first)) {
    const { status, stdout, stderr } = run(command, tool);
    assert.deepEqual({ status, stdout }, { status: 1, stdout: "" }, `${tool}\n${stderr}`);
    assert.notEqual(stderr.trim(), "", `${tool} should say why`);
  }
});
