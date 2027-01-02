import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";

const author = ["-c", "user.name=test", "-c", "user.email=test@example.invalid"];
const checker = join(import.meta.dirname, "check-goal-completion.ts");
const milestone = { number: 1, title: "最初の段階（GOAL-1234）" };
const review = { state: "open", number: 43, title: "点検", body: "- [x] 棚卸し" };
const other = { ...review, number: 44, title: "資料を直す" };

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "whyline-goal-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: cwd + delimiter + process.env.PATH, HOME: cwd, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: "pipe" }).trim();
  const write = (file: string, text: string) => writeFileSync(join(cwd, file), text);
  const goals = (status: string, title = "目標") => write("ledger/goals.cue", [
    "package ledger",
    'nodes: "GOAL-1234": { kind: "Goal", status: "' + status + '", title: "' + title + '" }',
    'nodes: "GOAL-5678": { kind: "Goal", status: "done" }',
  ].join("\n"));
  const commit = (message: string) => {
    git("add", "ledger");
    git(...author, "commit", "--allow-empty", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const run = (base?: string) => {
    const result = spawnSync(process.execPath, [checker], {
      cwd, encoding: "utf8", timeout: 30_000,
      env: { ...env, CHECK_BASE: base },
    });
    assert.ifError(result.error);
    return result;
  };
  git("init", "-q", "-b", "main");
  mkdirSync(join(cwd, "ledger"));
  goals("active");
  commit("Closes #99");
  writeFileSync(join(cwd, "gh"), [
    "#!/bin/sh",
    'echo called >> calls',
    'case "$*" in',
    '  *milestones\\?*) cat milestones ;;',
    '  *issues\\?milestone=1\\&state=open*) cat issues ;;',
    '  *) exit 1 ;;',
    "esac",
  ].join("\n"), { mode: 0o755 });
  write("milestones", JSON.stringify([milestone]));
  return { git, goals, commit, run, write, called: () => existsSync(join(cwd, "calls")) };
}

test("main、完了済みの GOAL、題だけの変更、完了以外への変更では通信しない", t => {
  const { git, goals, commit, run, called } = fixture(t);
  assert.equal(run().status, 0);
  git("switch", "-qc", "topic");
  commit("通常の PR");
  assert.equal(run().status, 0);
  goals("active", "改題");
  commit("題だけを変更");
  assert.equal(run().status, 0);
  goals("dropped");
  assert.equal(run().status, 0);
  assert.equal(called(), false);
});

test("指定した基点の先のコミット本文からだけ点検を拾い、チェック済みなら通る", t => {
  const { git, goals, commit, run, write, called } = fixture(t);
  git("switch", "-qc", "lower");
  const base = commit("Closes #98");
  git("switch", "-qc", "topic");
  goals("done");
  commit("段階を終える\n\nCloses #43");
  write("issues", JSON.stringify([{ ...review, body: "- [x] 棚卸し\n\n~~~\n- [ ] 記入例\n~~~" }]));
  const result = run(base);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(called());
  git("switch", "-q", "lower");
  git(...author, "merge", "--no-ff", "-qm", "仮マージ Closes #97", "topic");
  const merged = run(base);
  assert.equal(merged.status, 0, merged.stderr);
});

test("残りがなければ通り、点検に漏れがなくてもほかに 1 件残れば落とす", t => {
  const { git, goals, commit, run, write } = fixture(t);
  git("switch", "-qc", "topic");
  goals("done");
  write("issues", "[]");
  assert.equal(run().status, 0);
  commit("Closes #43");
  write("issues", JSON.stringify([review, { ...other, title: "資料\n##[warning]を直す" }]));
  const result = run();
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /#44 資料 ## \[warning\]を直す/);
  assert.doesNotMatch(result.stderr, /#43|##\[/);
});

test("作業中の差分でも開いた Issue の番号・題と点検の未チェック項目を一緒に示す", t => {
  const { git, goals, commit, run, write } = fixture(t);
  git("switch", "-qc", "topic");
  commit("Closes #43");
  goals("done");
  write("issues", JSON.stringify([{ ...review, body: "- [x] 確認\r\n  - [ ] 棚卸し\r\n- [ ] 集計" }, other]));
  const result = run();
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /GOAL-1234.*閉じる、または別のマイルストーンに移して理由を書/);
  assert.match(result.stderr, /#44 資料を直す/);
  assert.match(result.stderr, /点検 #43/);
  assert.match(result.stderr, /- \[ \] 棚卸し/);
  assert.match(result.stderr, /- \[ \] 集計/);
  assert.doesNotMatch(result.stderr, /確認|#43 点検|GOAL-5678/);
});

test("Closes がないと除かず、点検だけに未チェック項目があっても、Closes が 2 件あっても落とす", t => {
  const { git, goals, commit, run, write } = fixture(t);
  git("switch", "-qc", "topic");
  goals("done");
  commit("Refs #43");
  write("issues", JSON.stringify([review]));
  const none = run();
  assert.equal(none.status, 1);
  assert.match(none.stderr, /#43 点検/);
  commit("Closes #43");
  write("issues", JSON.stringify([{ ...review, body: "- [ ] 棚卸し" }]));
  const unfinished = run();
  assert.equal(unfinished.status, 1);
  assert.match(unfinished.stderr, /棚卸し/);
  commit("Closes #44");
  write("issues", JSON.stringify([review, other]));
  const many = run();
  assert.equal(many.status, 1);
  assert.match(many.stderr, /Closes.*1 件だけ/);
  assert.match(many.stderr, /#43 点検/);
  assert.match(many.stderr, /#44 資料を直す/);
  write("issues", "[]");
  assert.equal(run().status, 1);
});

test("通信失敗、マイルストーンが 0 件か複数、基点や CUE の異常は評価不能で終了する", t => {
  const { goals, run, write } = fixture(t);
  goals("done");
  const failed = run();
  assert.equal(failed.status, 2);
  assert.match(failed.stderr, /評価できません.*GET repos\/\S+\/issues/);
  for (const milestones of [[], [milestone, { ...milestone, number: 2 }]]) {
    write("milestones", JSON.stringify(milestones));
    const ambiguous = run();
    assert.equal(ambiguous.status, 2);
    assert.match(ambiguous.stderr, /評価できません.*GOAL-1234.*マイルストーン/);
  }
  assert.equal(run("missing").status, 2);
  write("ledger/goals.cue", "nodes: {");
  const invalid = run();
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /評価できません.*cue export/);
});

test("点検用 Issue だけでも、記号や番号の違う未チェック項目をすべて示す", t => {
  const { git, goals, commit, run, write } = fixture(t);
  git("switch", "-qc", "topic");
  goals("done");
  commit("Closes #43");
  const body = "* [ ] 棚卸し\n+ [ ] 集計\n1. [ ] 配布\n- [X] 記録\n- 説明";
  write("issues", JSON.stringify([{ ...review, body }]));
  const result = run();
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /\* \[ \] 棚卸し/);
  assert.match(result.stderr, /\+ \[ \] 集計/);
  assert.match(result.stderr, /1\. \[ \] 配布/);
  assert.doesNotMatch(result.stderr, /記録|説明/);

  write("issues", JSON.stringify([{ ...review, body: "- [ ]" }]));
  assert.equal(run().status, 1);
  write("issues", JSON.stringify([{ ...review, body: "* [x] 確認\n+ [X] [ ]\n1. [x] 配布" }]));
  assert.equal(run().status, 0);
});
