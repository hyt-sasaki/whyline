// REQ-x7kd: after an agent edits a file, a PostToolUse hook runs `whyline check` and hands the violations back.
// Both agents read hookSpecificOutput.additionalContext from stdout on exit 0. Exit 2 and decision "block" are the
// ways to push back on a tool call, so the hook uses neither: the edit has already happened, and this only informs.
// The test runs the hook commands of the kit's own repository. How they reach `whyline check` is up to them.
// AGENTS.md tells agents without hooks to do the same by hand. That sentence is checked in review.
// One test on purpose: while REQ-x7kd is pending, every pending test must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { KIT, check, kitCopy, ledger, pathWithoutCue, violations, which } from "./run.ts";

const AGENTS = [
  { settings: ".claude/settings.json", edits: ["Edit", "Write", "NotebookEdit"], others: ["Bash", "Read"] },
  { settings: ".codex/hooks.json", edits: ["apply_patch"], others: ["Bash"] },
];
const LIMIT_MS = 2000;
// Claude Code moves a longer additionalContext to a file and shows only its beginning.
const LIMIT_CHARS = 10_000;

function hooksFor(settings: string, tool: string): string[] {
  const groups: { matcher?: string; hooks: { command: string }[] }[] =
    JSON.parse(readFileSync(join(KIT, settings), "utf8")).hooks.PostToolUse ?? [];
  return groups.filter(({ matcher }) => !matcher || matcher === "*" || new RegExp(`^(?:${matcher})$`).test(tool))
    .flatMap((group) => group.hooks.map(({ command }) => command));
}

/** How many times longer than its CPU time this process takes now: 1 on an idle machine. */
function slowdown(): number {
  const cpu = process.cpuUsage();
  const started = performance.now();
  let spentMs = 0;
  while (spentMs < 300) {
    const { user, system } = process.cpuUsage(cpu);
    spentMs = (user + system) / 1000;
  }
  return Math.max(1, (performance.now() - started) / spentMs);
}

test("the PostToolUse hooks return the violations and their fixes after an edit, and never block it", (t) => {
  // The kit has pending requirements of its own, so a clean copy also shows that pending findings are not violations.
  const kit = kitCopy(t);
  const broken = join(kit, "ledger/broken.cue");
  const toolInput = {
    Edit: { file_path: broken, old_string: "a", new_string: "b" },
    Write: { file_path: broken, content: "x" },
    NotebookEdit: { notebook_path: join(kit, "n.ipynb"), new_source: "x" },
    apply_patch: { command: "*** Begin Patch\n*** Add File: ledger/broken.cue\n+x\n*** End Patch" },
  } as Record<string, object>;
  // Agents may start in a subdirectory.
  const cwd = join(kit, "src");
  const run = (command: string, tool: string, env: { PATH?: string } = {}) => {
    const started = performance.now();
    // The last line of `times` is the user and system time of the hook and the processes it waited for.
    const { status, stdout, stderr, output } = spawnSync("sh", ["-c", 'sh -c "$1" 3>&-; status=$?; times >&3; exit $status', "sh", command], {
      cwd, encoding: "utf8", timeout: 30_000, stdio: ["pipe", "pipe", "pipe", "pipe"],
      env: { ...process.env, CLAUDE_PROJECT_DIR: kit, MISE_TRUSTED_CONFIG_PATHS: kit, ...env },
      input: JSON.stringify({
        session_id: "s", transcript_path: null, cwd, permission_mode: "default", hook_event_name: "PostToolUse",
        tool_name: tool, tool_use_id: "u", tool_input: toolInput[tool], tool_response: {},
      }),
    });
    const ms = performance.now() - started;
    const spent = /(\d+)m([\d.]+)s (\d+)m([\d.]+)s\n$/.exec(output[3] ?? "");
    assert.ok(spent, stderr);
    const [userMin, userSec, systemMin, systemSec] = spent.slice(1).map(Number);
    return { status, stdout, stderr, ms, cpuMs: ((userMin + systemMin) * 60 + userSec + systemSec) * 1000 };
  };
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

  // Nothing to say: no output. The best of three runs is the least disturbed by the other tests. They can still
  // stretch every run, so a run over the limit leaves out the time its CPU use waited for them. Any other waiting counts.
  // The hook runs two commands at once, so half of its CPU time is the least that its own elapsed time contains.
  for (const { command, tool, first } of calls) {
    const runs = (first ? [1, 2, 3] : [1]).map(() => {
      const result = run(command, tool);
      return result.ms <= LIMIT_MS ? result : { ...result, ms: result.ms - result.cpuMs / 2 * (slowdown() - 1) };
    });
    for (const { status, stdout, stderr } of runs) {
      assert.deepEqual({ status, stdout, stderr }, { status: 0, stdout: "", stderr: "" }, `${tool} on a clean ledger`);
    }
    const best = Math.min(...runs.map(({ ms }) => ms));
    if (first) assert.ok(best <= LIMIT_MS, `${tool} took ${best.toFixed(0)} ms without the load of other processes`);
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
