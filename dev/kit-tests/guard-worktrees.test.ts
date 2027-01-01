import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { GOAL, GROUP, KIT, REQ, ledger, makeRepo } from "../../acceptance/run.ts";
import { hookTargets } from "../../src/kernel/edit-hook.ts";

/** 検査側は rules/ と ledger/、実装側は src/ のリポジトリ。folder を渡すと、プロジェクトをその中に置く。 */
function project(folder = "") {
  const root = makeRepo(Object.fromEntries(Object.entries({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    "ledger/paths.cue": ledger('paths: {"ledger/": "contract", "rules/": "check", "src/": "impl", "docs/": "free"}'),
    "rules/a.rq": "\n", "src/a.ts": "\n", "docs/a.md": "\n",
  }).map(([path, text]) => [join(folder, path), text])));
  return { root, home: join(root, folder), git: (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" }) };
}

function write(path: string, text = "// changed\n") {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function call(cwd: string, paths: string[]) {
  const command = ["*** Begin Patch", ...paths.flatMap((path) => [`*** Update File: ${path}`, "@@", "-", "+x"]), "*** End Patch"].join("\n");
  return { cwd, hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command } };
}

/** 1 つのパッチで paths をまとめて編集する。インストールしたフックと同じく、プロジェクトのフォルダーで動かす。 */
function guard(cwd: string, paths: string[], env: NodeJS.ProcessEnv = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(KIT, "src/tools/guard.ts")], {
    cwd, env: { ...process.env, ...env }, encoding: "utf8", timeout: 60_000, input: JSON.stringify(call(cwd, paths)),
  });
  assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
  const { permissionDecision, permissionDecisionReason = "", additionalContext = "" } = JSON.parse(stdout).hookSpecificOutput;
  return { permissionDecision, reason: permissionDecisionReason as string, notice: additionalContext as string };
}

test("編集するファイルごとに、いちばん内側の worktree を選ぶ。同じリポジトリの worktree でなければ、別の worktree に数えない", (t) => {
  const { root, git } = project();
  const [inner, outer] = [join(root, ".claude/worktrees/task"), `${root}-task`];
  const stranger = project().root;
  const original = process.cwd();
  t.after(() => {
    process.chdir(original);
    rmSync(outer, { recursive: true, force: true });
  });
  for (const dir of [inner, outer]) git("worktree", "add", "-q", "--detach", dir);
  symlinkSync(outer, join(root, "link"));
  git("init", "-q", "--separate-git-dir", join(root, ".git/nested"), join(root, "rules/nested"));
  const targets = (project: string, ...paths: string[]) => {
    process.chdir(project);
    const { edits, elsewhere } = hookTargets(call(project, paths));
    return [edits.map(({ path }) => path), elsewhere];
  };

  assert.deepEqual(targets(root, "src/a.ts", "rules/nested/a.rq"), [["src/a.ts", "rules/nested/a.rq"], []]);
  assert.deepEqual(targets(root, "src/a.ts", join(inner, "rules/a.rq"), join(inner, "src/a.ts"), join(outer, "new/a.ts")),
    [["src/a.ts"], [inner, outer]]);
  assert.deepEqual(targets(root, join(inner, "rules/a.rq")), [[], [inner]]);
  assert.deepEqual(targets(root, "link/rules/a.rq"), [[], [outer]]);
  assert.deepEqual(targets(inner, "rules/a.rq", join(root, "rules/a.rq")), [["rules/a.rq"], [root]]);
  assert.deepEqual(targets(join(outer, "src"), "a.ts", "../rules/a.rq"), [["a.ts"], []]);
  assert.deepEqual(targets(root, join(stranger, "rules/a.rq"), join(tmpdir(), "outside.txt")), [[], []]);
  // ファイルを取り出していないリポジトリのフォルダーは、worktree ではない。
  git("config", "core.bare", "true");
  assert.deepEqual(targets(inner, join(root, "rules/a.rq")), [[], []]);
});

test("プロジェクトの外を編集したとき、Git のリポジトリがなければ何も知らせず、.git が壊れていれば理由を知らせる", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-no-git-"));
  const original = process.cwd();
  t.after(() => {
    process.chdir(original);
    rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  const outside = () => hookTargets(call(dir, ["a.ts", join(tmpdir(), "outside.txt")])).elsewhere;

  assert.deepEqual(outside(), []);
  writeFileSync(join(dir, ".git"), "gitdir: /missing\n");
  assert.throws(outside, /worktree の一覧を読めません。\nfatal: not a git repository: /);
});

/** 元のフォルダーは変えず、worktree を names の数だけ足す。 */
function withWorktrees(t: TestContext, folder: string, ...names: string[]) {
  const { root, home, git } = project(folder);
  const dirs = names.map((name) => `${root}-${name}`);
  t.after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });
  for (const dir of dirs) git("worktree", "add", "-q", "--detach", dir);
  return { root, home, dirs: dirs.map((dir) => join(dir, folder)) };
}

test("別の worktree の編集は、その worktree の変更で判定する。判定できない worktree があっても、止める", (t) => {
  const { root, home, dirs: [changed, broken] } = withWorktrees(t, "", "changed", "broken");
  write(join(changed, "src/a.ts"));
  write(join(broken, "ledger/paths.cue"), "package ledger\npaths: {");
  // Git のエイリアスから動くと、環境変数が元のリポジトリを指す。
  const { permissionDecision, reason } = guard(home, ["rules/a.rq", join(broken, "rules/a.rq"), join(changed, "rules/a.rq")],
    { GIT_DIR: join(root, ".git"), GIT_WORK_TREE: root });
  assert.equal(permissionDecision, "deny");
  assert.ok(reason.includes(changed) && reason.includes("rules/a.rq") && !reason.includes(broken), reason);
});

test("別の worktree の編集を判定できなければ、止めずに、worktree ごとに理由を知らせる", (t) => {
  // プロジェクトが下のフォルダーにあるので、変更があると分類できない。
  const { home, dirs: [changed, removed] } = withWorktrees(t, "app", "changed", "removed");
  write(join(changed, "src/a.ts"));
  rmSync(removed, { recursive: true });
  const { permissionDecision, notice } = guard(home, ["rules/a.rq", join(changed, "rules/a.rq"), join(removed, "rules/a.rq")]);
  assert.equal(permissionDecision, undefined);
  const [first, second] = notice.split(/(?<=実行してください。)\n/);
  assert.match(first, new RegExp(`^別の worktree（${RegExp.escape(changed)}）の編集：.*下のフォルダー app/ .*\n次にすること：.*最上位で`, "s"));
  assert.ok(second.includes(`別の worktree（${removed}）で判定できません。`), second);
});
