// REQ-avk3: whyline guard reads a PreToolUse hook call on stdin. It denies an edit to the opposite side
// (REQ-2cmn) of a branch that has touched only one side, before the edit happens.
// Input: Claude Code sends Edit, Write and NotebookEdit with an absolute path. Codex sends apply_patch with
// the patch text in tool_input.command, and its paths are relative to cwd.
// Output: a denial is JSON with exit 0. Everything else prints nothing on stdout: an explicit "allow" would skip
// the user's own permission prompt. Exit 2 blocks the edit in both agents, so "cannot evaluate" is exit 1 here.
// One test on purpose: while REQ-avk3 is pending, every pending test must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { GOAL, KIT, REQ, SPEC, ledger, makeRepo, pathWithoutCue, pendingMarker } from "./run.ts";

const BASE = {
  "ledger/ledger.cue": ledger(GOAL, REQ, SPEC),
  "ledger/paths.cue": ledger(
    `paths: "ledger/": "contract"`, `paths: "acceptance/": "contract"`, `paths: "rules/": "check"`,
    `paths: "src/": "impl"`, `paths: "docs/": "free"`,
  ),
  // Classes may live in any ledger file, as whyline check reads them all.
  "ledger/more.cue": ledger(`paths: "src/auth/": "hard"`),
  "ledger/pending/REQ-0001.cue": pendingMarker("REQ-0001"),
  "rules/a.rq": "\n",
  "src/a.ts": "\n",
  "src/auth/b.ts": "\n",
  "docs/a.md": "\n",
};

type Call = { tool_name: string; tool_input: Record<string, string> };
const edit = (file_path: string): Call => ({ tool_name: "Edit", tool_input: { file_path, old_string: "a", new_string: "b" } });
const write = (file_path: string): Call => ({ tool_name: "Write", tool_input: { file_path, content: "x" } });
const patch = (...lines: string[]): Call =>
  ({ tool_name: "apply_patch", tool_input: { command: ["*** Begin Patch", ...lines, "*** End Patch"].join("\n") } });

function repo(t: TestContext) {
  const dir = makeRepo(BASE);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  const put = (path: string, body = "// changed\n") => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  const commit = (...paths: string[]) => {
    for (const path of paths) put(path);
    git("add", "-A");
    git("commit", "-qm", "change");
  };
  git("switch", "-qc", "work");
  return { dir, git, put, commit };
}

/** The kit's working tree as a repository of its own, on a branch that has changed one implementation file. */
function kitCopy(t: TestContext): string {
  const files = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: KIT, encoding: "utf8" }).stdout;
  const dir = makeRepo({ "ledger/fixture.cue": ledger(`paths: "src/": "impl"`, `paths: "acceptance/": "contract"`) });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of files.split("\0")) {
    if (path && existsSync(join(KIT, path))) cpSync(join(KIT, path), join(dir, path), { verbatimSymlinks: true });
  }
  for (const args of [["add", "-A"], ["commit", "-qm", "kit"], ["update-ref", "refs/remotes/origin/main", "HEAD"]]) {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  symlinkSync(join(KIT, "node_modules"), join(dir, "node_modules"));
  writeFileSync(join(dir, "src/new.ts"), "// changed\n");
  return dir;
}

function guard(cwd: string, call: Call, env: { PATH?: string } = {}) {
  const r = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "guard"], {
    cwd, env: { ...process.env, ...env }, encoding: "utf8", timeout: 60_000,
    input: JSON.stringify({ session_id: "s", transcript_path: null, cwd, permission_mode: "default", hook_event_name: "PreToolUse", tool_use_id: "u", ...call }),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function denied(cwd: string, call: Call, ...paths: string[]) {
  const label = JSON.stringify(call.tool_input);
  const r = guard(cwd, call);
  assert.equal(r.status, 0, `${label}\n${r.stderr}`);
  assert.notEqual(r.stdout, "", `${label} should be denied`);
  const { hookEventName, permissionDecision, permissionDecisionReason, ...rest } = JSON.parse(r.stdout).hookSpecificOutput;
  assert.deepEqual({ hookEventName, permissionDecision, rest }, { hookEventName: "PreToolUse", permissionDecision: "deny", rest: {} }, label);
  for (const path of paths) {
    assert.ok(permissionDecisionReason.includes(path), `${label}: the reason should name ${path}: ${permissionDecisionReason}`);
  }
}
function passed(cwd: string, call: Call) {
  const r = guard(cwd, call);
  assert.deepEqual({ status: r.status, stdout: r.stdout }, { status: 0, stdout: "" }, `${JSON.stringify(call.tool_input)}\n${r.stderr}`);
}

test("whyline guard denies the opposite side of a one-sided branch and stays silent otherwise", (t) => {
  // A branch that has touched neither side may start on either one, but one edit may not start on both.
  const fresh = repo(t);
  const at = (path: string) => join(fresh.dir, path);
  for (const path of ["src/a.ts", "rules/a.rq", "acceptance/new.test.ts"]) passed(fresh.dir, edit(at(path)));
  denied(fresh.dir, patch("*** Update File: src/a.ts", "@@", "-", "+x", "*** Update File: rules/a.rq", "@@", "-", "+x"), "src/a.ts", "rules/a.rq");
  // A free path does not put the branch on a side, even when it is changed.
  fresh.commit("docs/a.md");
  passed(fresh.dir, edit(at("src/a.ts")));

  // An implementation branch: committed work.
  const impl = repo(t);
  impl.commit("src/a.ts");
  // Main moves on after the branch point. Its changes are not this branch's.
  impl.git("switch", "-q", "main");
  impl.commit("rules/later.rq");
  impl.git("update-ref", "refs/remotes/origin/main", "HEAD");
  impl.git("switch", "-q", "work");
  // The remote is unreachable, so a guard that fetches the base fails or stalls.
  impl.git("remote", "add", "origin", "https://unreachable.invalid/x.git");
  const inImpl = (path: string) => join(impl.dir, path);
  for (const path of ["rules/a.rq", "rules/new/deep.rq", "ledger/paths.cue", "acceptance/new.test.ts", "src/auth/b.ts"]) {
    denied(impl.dir, edit(inImpl(path)), path);
    denied(impl.dir, write(inImpl(path)), path);
  }
  denied(impl.dir, { tool_name: "NotebookEdit", tool_input: { notebook_path: inImpl("rules/n.ipynb"), new_source: "x" } }, "rules/n.ipynb");
  // The path is judged where the links lead, for existing and new files.
  mkdirSync(inImpl("docs/links"), { recursive: true });
  symlinkSync(inImpl("rules"), inImpl("docs/links/r"));
  symlinkSync(inImpl("rules/a.rq"), inImpl("src/link.rq"));
  denied(impl.dir, edit(inImpl("docs/links/r/a.rq")), "rules/a.rq");
  denied(impl.dir, write(inImpl("docs/links/r/new.rq")), "rules/new.rq");
  denied(impl.dir, edit(inImpl("src/link.rq")), "rules/a.rq");
  denied(impl.dir, edit(inImpl("src/../rules/a.rq")), "rules/a.rq");
  // The agent may have opened the repository itself through a link.
  const opened = `${impl.dir}-link`;
  symlinkSync(impl.dir, opened);
  t.after(() => rmSync(opened, { force: true }));
  denied(opened, edit(join(opened, "rules/a.rq")), "rules/a.rq");
  denied(impl.dir, edit(join(opened, "rules/a.rq")), "rules/a.rq");
  denied(opened, patch("*** Update File: rules/a.rq", "@@", "-", "+x"), "rules/a.rq");
  // The hook may run in a subdirectory: Codex resolves the patch paths from cwd.
  denied(inImpl("src"), patch("*** Update File: ../rules/a.rq", "@@", "-", "+x"), "rules/a.rq");
  denied(impl.dir, patch("*** Add File: rules/b.rq", "+x"), "rules/b.rq");
  denied(impl.dir, patch("*** Delete File: rules/a.rq"), "rules/a.rq");
  denied(impl.dir, patch("*** Update File: src/a.ts", "*** Move to: rules/moved.ts", "@@", "-", "+x"), "rules/moved.ts");
  denied(impl.dir, patch("*** Update File: docs/a.md", "@@", "-", "+x", "*** Update File: rules/a.rq", "@@", "-", "+x"), "rules/a.rq");
  // REQ-8nye: the implementation may remove a pending marker, but not edit it.
  passed(impl.dir, patch("*** Delete File: ledger/pending/REQ-0001.cue"));
  denied(impl.dir, patch("*** Update File: ledger/pending/REQ-0001.cue", "@@", "-", "+x"), "ledger/pending/REQ-0001.cue");
  // Text inside a patch is not a file header.
  passed(impl.dir, patch("*** Update File: src/a.ts", "@@", "-", "+*** Update File: rules/a.rq"));
  for (const path of ["src/a.ts", "src/new.ts", "docs/a.md", "unclassified.txt"]) passed(impl.dir, edit(inImpl(path)));
  passed(impl.dir, write(join(tmpdir(), "outside.txt")));
  passed(impl.dir, { tool_name: "Bash", tool_input: { command: "cat rules/a.rq" } });
  passed(impl.dir, { tool_name: "Read", tool_input: { file_path: inImpl("rules/a.rq") } });

  // A check-side branch: the other direction, and work that is not committed (tracked, then untracked).
  const checks = repo(t);
  checks.put("rules/a.rq");
  denied(checks.dir, edit(join(checks.dir, "src/a.ts")), "src/a.ts");
  passed(checks.dir, edit(join(checks.dir, "acceptance/new.test.ts")));
  checks.git("checkout", "-q", "--", ".");
  passed(checks.dir, edit(join(checks.dir, "src/a.ts")));
  checks.put("acceptance/new.test.ts");
  denied(checks.dir, edit(join(checks.dir, "src/a.ts")), "src/a.ts");

  // Removing a marker keeps the branch on the implementation side.
  const marker = repo(t);
  rmSync(join(marker.dir, "ledger/pending/REQ-0001.cue"));
  marker.commit("src/a.ts");
  denied(marker.dir, edit(join(marker.dir, "rules/a.rq")), "rules/a.rq");

  // A branch that is already mixed must be able to undo either side. whyline check reports it.
  const mixed = repo(t);
  mixed.commit("src/a.ts", "rules/a.rq");
  passed(mixed.dir, edit(join(mixed.dir, "src/a.ts")));
  passed(mixed.dir, edit(join(mixed.dir, "rules/a.rq")));

  // Without any class there are no sides.
  const bare = repo(t);
  bare.put("ledger/paths.cue", ledger());
  bare.put("ledger/more.cue", ledger());
  bare.commit("src/a.ts");
  passed(bare.dir, edit(join(bare.dir, "rules/a.rq")));

  // Cannot evaluate: say why, but do not block, or the broken file could never be repaired.
  const broken = repo(t);
  broken.commit("src/a.ts");
  const target = edit(join(broken.dir, "ledger/paths.cue"));
  const noCue = guard(broken.dir, target, { PATH: pathWithoutCue() });
  broken.put("ledger/paths.cue", "package ledger\npaths: {");
  const syntax = guard(broken.dir, target);
  broken.git("checkout", "-q", "--", ".");
  broken.git("update-ref", "-d", "refs/remotes/origin/main");
  broken.git("branch", "-qD", "main");
  const noBase = guard(broken.dir, target);
  for (const [name, r] of Object.entries({ noCue, syntax, noBase })) {
    assert.deepEqual({ status: r.status, stdout: r.stdout }, { status: 1, stdout: "" }, `${name}\n${r.stderr}`);
    assert.notEqual(r.stderr.trim(), "", `${name} should say why`);
  }

  // The kit's own repository calls the guard from both agents. Run its real hook commands in a copy that has
  // classes and an implementation change: the call must reach the guard, and the denial must reach the agent.
  const kit = kitCopy(t);
  const inactive = pathWithoutCue("mise", "readlink", "sh");
  const outside = join(tmpdir(), "outside");
  const notebook = (notebook_path: string): Call => ({ tool_name: "NotebookEdit", tool_input: { notebook_path } });
  const claude = [edit, write, notebook];
  const codex = (path: string) => patch(`*** Add File: ${path}`, "+x");
  for (const [settings, calls] of [[".claude/settings.json", claude], [".codex/hooks.json", [codex]]] as const) {
    const groups: { matcher?: string; hooks: { command: string }[] }[] =
      JSON.parse(readFileSync(join(KIT, settings), "utf8")).hooks.PreToolUse ?? [];
    for (const call of calls) {
      const hook = (path: string) => {
        const { tool_name, tool_input } = call(path);
        const commands = groups.filter(({ matcher }) => !matcher || matcher === "*" || new RegExp(`^(?:${matcher})$`).test(tool_name))
          .flatMap((group) => group.hooks.map((entry) => entry.command)).filter((command) => /\bguard\b/.test(command));
        assert.equal(commands.length, 1, `${settings} should call whyline guard once for ${tool_name}`);
        // Agents may start in a subdirectory.
        const cwd = join(kit, "src");
        const run = (PATH?: string) => {
          const r = spawnSync("sh", ["-c", commands[0]], {
            cwd, encoding: "utf8", env: { ...process.env, PATH, CLAUDE_PROJECT_DIR: kit, MISE_TRUSTED_CONFIG_PATHS: kit },
            input: JSON.stringify({ cwd, hook_event_name: "PreToolUse", tool_name, tool_input }),
          });
          assert.deepEqual({ status: r.status, stderr: r.stderr }, { status: 0, stderr: "" }, `${settings} ${tool_name} PATH=${PATH}`);
          return r.stdout;
        };
        const stdout = run(process.env.PATH);
        // The agent's shell may not have activated mise. The hook must then find node and cue by itself.
        assert.equal(run(inactive), stdout, `${settings} should answer the same without node and cue on PATH`);
        return stdout;
      };
      assert.equal(hook(outside), "", `${settings} should not deny a file outside the repository`);
      const denial = hook(join(kit, "acceptance/new.ts"));
      assert.notEqual(denial, "", `${settings} should pass the denial on to the agent`);
      const { permissionDecision, permissionDecisionReason } = JSON.parse(denial).hookSpecificOutput;
      assert.equal(permissionDecision, "deny", settings);
      assert.ok(permissionDecisionReason.includes("acceptance/new.ts"), permissionDecisionReason);
    }
  }
});
