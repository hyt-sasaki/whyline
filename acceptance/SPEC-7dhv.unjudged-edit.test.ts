// SPEC-7dhv: an edit that whyline guard cannot judge is not stopped, and the agent is told why, every time. Exit 1 and
// stderr reach no agent, so a changed field name would switch the guard off without anyone noticing.
// One test on purpose: while SPEC-7dhv is pending, every pending test must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { GOAL, KIT, REQ, GROUP, ledger, makeRepo, pathWithoutCue } from "./run.ts";

const PATHS = ledger(`paths: "rules/": "check"`, `paths: "src/": "impl"`, `paths: "docs/": "free"`);

test("編集を判定できないときは、止めずに理由をエージェントに知らせ、呼び出しと分からなければ標準エラーに出す", (t) => {
  // An implementation branch: an edit under rules/ is denied while everything works.
  const dir = makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP), "ledger/paths.cue": PATHS, "rules/a.rq": "\n", "docs/a.md": "\n" });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  git("switch", "-qc", "work");
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src/a.ts"), "// changed\n");

  const run = (input: string, PATH = process.env.PATH) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "guard"],
      { cwd: dir, env: { ...process.env, PATH }, encoding: "utf8", timeout: 60_000, input });
    return { status, stdout, stderr };
  };
  const call = (tool_name: string, tool_input: unknown, rest = {}) =>
    JSON.stringify({ session_id: "s", cwd: dir, hook_event_name: "PreToolUse", tool_name, tool_input, ...rest });
  const edit = (path: string) => call("Edit", { file_path: join(dir, path), old_string: "a", new_string: "b" });
  const check = edit("rules/a.rq");
  const told = (label: string, { status, stdout, stderr }: ReturnType<typeof run>) => {
    assert.equal(status, 0, `${label}\n${stderr}`);
    assert.notEqual(stdout, "", `${label}: the agent should be told`);
    const { hookEventName, additionalContext, ...rest } = JSON.parse(stdout).hookSpecificOutput;
    assert.deepEqual({ hookEventName, rest }, { hookEventName: "PreToolUse", rest: {} }, label);
    assert.ok(typeof additionalContext === "string" && additionalContext.trim() !== "", label);
    return additionalContext as string;
  };
  const silent = (label: string, { status, stdout, stderr }: ReturnType<typeof run>) =>
    assert.deepEqual({ status, stdout }, { status: 0, stdout: "" }, `${label}\n${stderr}`);
  const failed = (label: string, { status, stdout, stderr }: ReturnType<typeof run>) => {
    assert.deepEqual({ status, stdout }, { status: 1, stdout: "" }, `${label}\n${stderr}`);
    assert.notEqual(stderr.trim(), "", `${label} should say why`);
  };
  assert.equal(JSON.parse(run(check).stdout).hookSpecificOutput.permissionDecision, "deny"); // 対：判定できれば止める

  // The agent renamed or dropped a field, or changed the patch format.
  for (const [label, input] of Object.entries({
    "file_path renamed": call("Edit", { path: join(dir, "rules/a.rq") }),
    "notebook_path renamed": call("NotebookEdit", { path: join(dir, "rules/a.ipynb") }),
    "command renamed": call("apply_patch", { patch: "*** Begin Patch" }),
    "no tool_input": call("Write", undefined),
    "no tool_name": JSON.stringify({ cwd: dir, hook_event_name: "PreToolUse", tool_input: {} }),
    "no cwd": call("Edit", { file_path: "rules/a.rq" }, { cwd: undefined }),
    "unknown patch": call("apply_patch", { command: "--- a/rules/a.rq\n+++ b/rules/a.rq" }),
    "shell command renamed": call("Bash", { script: "ls" }),
  })) told(label, run(input));

  // The ledger cannot be read. The second call is told as well.
  for (const label of ["no cue", "no cue, again"]) told(label, run(check, pathWithoutCue()));
  writeFileSync(join(dir, "ledger/paths.cue"), "package ledger\npaths: {");
  assert.match(told("broken paths.cue", run(check)), /paths\.cue/); // どのファイルを直すかが分かる
  writeFileSync(join(dir, "ledger/paths.cue"), PATHS);

  // The guard's own process is killed, here by its child. The entry point must not turn that into a 2, which blocks the edit.
  const bin = pathWithoutCue();
  writeFileSync(join(bin, "cue"), '#!/bin/sh\nkill -KILL "$PPID"\n', { mode: 0o755 });
  failed("killed", run(check, [bin, process.env.PATH ?? ""].join(delimiter)));

  // Not known to be a PreToolUse call: an answer in its form could be read as another hook's.
  failed("not JSON", run("not json"));
  failed("empty", run(""));
  failed("null", run("null"));
  failed("no event name", run(JSON.stringify({ cwd: dir, tool_name: "Edit", tool_input: {} })));

  // No base: only an edit that needs a side is told about.
  git("update-ref", "-d", "refs/remotes/origin/main");
  git("branch", "-qD", "main");
  told("no base", run(check));
  silent("no base, free path", run(edit("docs/a.md")));
  silent("no base, unclassified path", run(edit("notes.txt")));
  silent("no base, outside", run(edit("../outside.txt")));
});
