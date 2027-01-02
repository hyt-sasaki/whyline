import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { git } from "../../modules/external/git.ts";

const dirs = [".claude/skills", ".agents/skills"];
const source = "apm/.apm/skills";

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "whyline-skill-links-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  git(cwd, "init", "-q");
  writeFileSync(join(cwd, "apm.lock.yaml"), `dependencies:
- deployed_files:
  - .claude/skills/outside
  - .claude/skills/outside/SKILL.md
local_deployed_files:
- .agents/skills/own/SKILL.md
`);
  for (const dir of dirs) mkdirSync(join(cwd, dir), { recursive: true });
  for (const name of ["whyline-upstream", "whyline-change", "whyline-inconsistency"]) {
    mkdirSync(join(cwd, source, name), { recursive: true });
    writeFileSync(join(cwd, source, name, "SKILL.md"), name);
    for (const dir of dirs) symlinkSync(`../../${source}/${name}`, join(cwd, dir, name));
  }
  function check() {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "check-skill-links.ts")], {
      cwd, encoding: "utf8", timeout: 10_000,
    });
    assert.ifError(result.error);
    return result;
  }
  return { cwd, check };
}

test("両方のフォルダーから本文を読み、既存のスキルや通常のファイル、切れていないリンクは通す", t => {
  const { cwd, check } = fixture(t);
  for (const dir of dirs) {
    mkdirSync(join(cwd, dir, "existing"));
    writeFileSync(join(cwd, dir, "existing/SKILL.md"), "existing");
    writeFileSync(join(cwd, dir, "README.md"), "text");
    symlinkSync("existing", join(cwd, dir, "alias"));
  }
  const result = check();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /SKILL.md を 6 件/);
  assert.equal(result.stderr, "");
});

for (const dir of dirs) {
  test(`${dir} のリンクが 1 本切れたら場所、実際のリンク先、改名する PR の順を示す`, t => {
    const { cwd, check } = fixture(t);
    const path = `${dir}/whyline-change`;
    unlinkSync(join(cwd, path));
    symlinkSync("../../missing", join(cwd, path));
    const result = check();
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(`${path} → ../../missing`), result.stderr);
    assert.match(result.stderr, /リンク先がありません.*\.\.\/\.\.\/apm\/\.apm\/skills\/whyline-change/);
    assert.match(result.stderr, /5 つの PR.*実装側.*self-use\.ts.*検査側.*外す.*実装側.*名前を変える.*検査側.*新しいリンクを置.*実装側.*use に戻す/s);
  });
}

test("配布元だけを改名すると、同じスキルを指す 2 本が切れる", t => {
  const { cwd, check } = fixture(t);
  renameSync(join(cwd, source, "whyline-change"), join(cwd, source, "renamed"));
  const result = check();
  assert.equal(result.status, 1);
  for (const dir of dirs) assert.ok(result.stderr.includes(`${dir}/whyline-change → ../../${source}/whyline-change`));
  assert.match(result.stderr, /元に戻してください/);
  assert.match(result.stdout, /SKILL.md を 4 件/);
});

test("配るスキル以外の切れたリンクも両方のフォルダーからまとめて示す", t => {
  const { cwd, check } = fixture(t);
  for (const dir of dirs) symlinkSync("absent", join(cwd, dir, "other"));
  const result = check();
  assert.equal(result.status, 1);
  for (const dir of dirs) assert.ok(result.stderr.includes(`${dir}/other → absent`), result.stderr);
  assert.match(result.stderr, /張り直してください/);
});

test("リンクが通常ファイルとして取り出されたら落とす", t => {
  const { cwd, check } = fixture(t);
  for (const dir of dirs) {
    unlinkSync(join(cwd, dir, "whyline-change"));
    writeFileSync(join(cwd, dir, "whyline-change"), `../../${source}/whyline-change`);
  }
  const result = check();
  assert.equal(result.status, 1);
  for (const dir of dirs) assert.ok(result.stderr.includes(`${dir}/whyline-change に ../../${source}/whyline-change`));
});

test("配布元の絶対パスや別のスキルへの相対リンクは、本文があっても落とす", t => {
  const { cwd, check } = fixture(t);
  for (const dir of dirs) unlinkSync(join(cwd, dir, "whyline-change"));
  symlinkSync(join(cwd, source, "whyline-change"), join(cwd, dirs[0], "whyline-change"));
  symlinkSync(`../../${source}/whyline-upstream`, join(cwd, dirs[1], "whyline-change"));
  const result = check();
  assert.equal(result.status, 1);
  assert.equal(result.stderr.match(/相対リンクに直して/g)?.length, 2);
});

test("配布元にフォルダーだけ残っても、空の本文に置き換わっても落とす", t => {
  const { cwd, check } = fixture(t);
  unlinkSync(join(cwd, source, "whyline-change/SKILL.md"));
  writeFileSync(join(cwd, source, "whyline-upstream/SKILL.md"), "  \n");
  const result = check();
  assert.equal(result.status, 1);
  assert.equal(result.stderr.match(/SKILL.md を読めません/g)?.length, 4);
  assert.match(result.stdout, /SKILL.md を 2 件/);
});

test("Git に入れたファイルのうち、apm.lock.yaml にないものだけを、置き直し方と一緒に示して落とす", t => {
  const { cwd, check } = fixture(t);
  const put = (path: string) => {
    mkdirSync(join(cwd, path, ".."), { recursive: true });
    writeFileSync(join(cwd, path), "text");
  };
  for (const path of [".claude/skills/outside/SKILL.md", ".agents/skills/own/SKILL.md", ".claude/settings.json"]) put(path);
  git(cwd, "add", "-A");
  put(".claude/skills/outside/__pycache__/a.pyc");
  const clean = check();
  assert.equal(clean.status, 0, clean.stderr);

  const extra = [".agents/skills/own/memo.md", ".claude/rules/note.md", ".claude/skills/linked", ".claude/skills/new/SKILL.md"];
  for (const path of extra) if (path !== ".claude/skills/linked") put(path);
  symlinkSync("../../apm", join(cwd, ".claude/skills/linked"));
  git(cwd, "add", ...extra);
  const result = check();
  assert.equal(result.status, 1);
  assert.deepEqual(result.stderr.match(/^\S+(?= は apm\.lock\.yaml にありません)/gm), extra);
  assert.match(result.stderr, /\.apm\/skills\/ に.*apm\.yml に.*apm install/);
});
