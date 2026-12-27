import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

const checker = join(import.meta.dirname, "check-req-decisions.ts");
const req = { kind: "Req", goal: "GOAL-1234", statement: "仕様", verify: "manual" };
const decision = { kind: "Decision", title: "決定", status: "agreed", reversibility: "easy", why: "理由" };

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "whyline-req-decisions-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  const write = (file: string, nodes: object, more = "") =>
    writeFileSync(join(cwd, "ledger", file), `package ledger\nnodes: ${JSON.stringify(nodes)}\n${more}\n`);
  const commit = () => {
    git("add", "ledger");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "ledger");
    return git("rev-parse", "HEAD");
  };
  const check = (base?: string) => {
    const result = spawnSync(process.execPath, [checker], {
      cwd, encoding: "utf8", timeout: 30_000,
      env: { ...process.env, CHECK_BASE: base },
    });
    assert.ifError(result.error);
    return result;
  };
  git("init", "-q", "-b", "main");
  mkdirSync(join(cwd, "ledger"));
  copyFileSync(join(import.meta.dirname, "../ledger/schema.cue"), join(cwd, "ledger/schema.cue"));
  write("specs.cue", { "REQ-1111": req });
  commit();
  return { git, write, commit, check };
}

test("既存の REQ の書き換えは対象外で、追加した REQ は Decision が指すまで違反になる", t => {
  const { write, check } = fixture(t);
  write("specs.cue", { "REQ-1111": { ...req, statement: "修正" } });
  write("new.cue", { "REQ-2222": req });
  const missing = check();
  assert.equal(missing.status, 1, missing.stderr);
  assert.equal(missing.stderr.trim(), "REQ-2222 を足す理由を ledger/decisions.cue の Decision に書き、depends_on で指してください。");

  write("decisions.cue", { "DEC-1111": { ...decision, depends_on: ["REQ-2222"] } });
  const fixed = check();
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.match(fixed.stdout, /1 件、違反 0 件/);
});

test("SPEC も対象にし、REQ の種類を SPEC に変えただけなら求めない", t => {
  const { write, check } = fixture(t);
  const spec = { ...req, kind: "Spec" };
  write("specs.cue", { "REQ-1111": spec, "SPEC-2222": spec });
  write("legacy.cue", {}, 'legacy_spec_ids: ["REQ-1111"]');
  const result = check();
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.stderr.match(/(REQ|SPEC)-\d+/g), ["SPEC-2222"]);
});

test("既存の Decision も数え、本文や Group にしかない参照は数えず、抜けをすべて示す", t => {
  const { write, check, commit, git } = fixture(t);
  write("decisions.cue", { "DEC-1111": decision });
  commit();
  git("switch", "-qc", "topic");
  write("specs.cue", {
    "REQ-2222": req, "REQ-3333": req, "REQ-4444": req, "REQ-5555": req,
    "GROUP-1234": { kind: "Group", title: "見出し", reqs: ["REQ-4444"] },
  });
  write("decisions.cue", {
    "DEC-1111": { ...decision, depends_on: ["REQ-2222", "REQ-3333"] },
    "DEC-2222": { ...decision, why: "REQ-5555" },
  });
  commit();
  const result = check();
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.stderr.match(/REQ-\d+/g), ["REQ-4444", "REQ-5555"]);
  assert.match(result.stdout, /4 件、違反 2 件/);
});

test("手元では origin/main との共通祖先を使い、CHECK_BASE があればその基点を優先する", t => {
  const { write, check, commit, git } = fixture(t);
  git("switch", "-qc", "upstream");
  write("main.cue", { "REQ-2222": req });
  const remote = commit();
  git("update-ref", "refs/remotes/origin/main", remote);
  git("switch", "-q", "main");
  write("topic.cue", { "REQ-2222": req });
  commit();
  const local = check();
  assert.equal(local.status, 1, local.stderr);
  assert.match(local.stderr, /REQ-2222/);
  const pr = check(remote);
  assert.equal(pr.status, 0, pr.stderr);
  const invalid = check("invalid");
  assert.equal(invalid.status, 2, invalid.stderr);
  assert.match(invalid.stderr, /基点の SHA/);
});

test("基点の定義を評価できないときは、既存の REQ を新規扱いせずに終了コード 2 で止まる", t => {
  const { write, commit, check } = fixture(t);
  write("specs.cue", { "REQ-1111": { ...req, verify: "unknown" } });
  commit();
  write("specs.cue", { "REQ-1111": req });
  const result = check();
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /追加した REQ と SPEC を照合できません/);
  assert.doesNotMatch(result.stderr, /を足す理由/);
});
