import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitOutput, offlineGit } from "./external/git.ts";
import { createRepo } from "./issue-pr/output-diff.ts";
import { changedTests, compare, measuredMs, report } from "./tests-time.ts";

const path = "acceptance/SPEC-m8kt.linked-specs.test.ts";
const last = (text: string) => text.split("\n").at(-1);

test("増減と新規・削除を CPU 秒で示し、PR に貼る 1 行を最後に出す", () => {
  const increased = report([{ path, before: 800, after: 10_000 }]);
  assert.match(increased, /0\.8 → 10\.0（\+9\.2 CPU 秒）/);
  assert.equal(last(increased), "検査の時間：+9.2 CPU 秒（SPEC-m8kt +9.2）。同じ分の短縮：");
  assert.equal(last(report([{ path, before: 4300, after: 1100 }])), "検査の時間：-3.2 CPU 秒（SPEC-m8kt -3.2）。");
  const added = report([{ path, after: 9200 }]);
  assert.match(added, /なし → 9\.2/);
  assert.equal(last(added), last(increased));
  const removed = report([{ path: "dev/a.test.ts", before: 450 }]);
  assert.match(removed, /0\.45 → なし/);
  assert.equal(last(removed), "検査の時間：-0.45 CPU 秒（dev/a.test.ts -0.45）。");
});

test("合計が 2 CPU 秒増えたときからルール 2 と 3 を案内し、M1 と既存 PR を区別する", () => {
  const total = (before: number) => report([{ path, after: 3200 }, { path: "dev/b.test.ts", before }]);
  assert.doesNotMatch(total(1201), /ルール|同じ分の短縮/);
  assert.match(total(1201), /検査の時間：\+1\.999 CPU 秒/);
  const exact = total(1200);
  assert.match(exact, /開いていた PR は対象外/);
  assert.match(exact, /M1.*Issue を閉じる PR は増えた CPU 秒だけ.*短縮の欄を省いて/);
  assert.match(exact, /60 秒.*ルール 2、3/);
  assert.match(exact, /2\. .*増えた分以上.*2 回数えません/);
  assert.match(exact, /3\. .*試したこと.*足す理由.*管理者/);
  assert.equal(last(exact), "検査の時間：+2.0 CPU 秒（SPEC-m8kt +3.2、dev/b.test.ts -1.2）。同じ分の短縮：");
});

test("times の子プロセスの行を使い、起動エラーや途中終了を実装待ちの失敗と取り違えない", () => {
  const summary = JSON.stringify({ file: path });
  const outcome = (result: string) => JSON.stringify({ result }) + "\n" + summary;
  const run = { status: 0, signal: null, stdout: outcome("pass"), stderr: "0m9s 0m9s\n",
    output: [null, "", "", "0m0.001s 0m0.002s\n1m2.345s 2m3.005s\n"] };
  assert.equal(measuredMs(path, false, run), 185_350);
  const pending = { ...run, status: 1, stdout: outcome("fail") };
  assert.equal(measuredMs(path, true, pending), 185_350);
  assert.throws(() => measuredMs(path, false, pending));
  assert.throws(() => measuredMs(path, true, run));
  assert.throws(() => measuredMs("acceptance/other.test.ts", false, run));
  assert.throws(() => measuredMs(path, false, { ...run, stdout: run.stdout + "\n" + summary }));
  for (const stdout of [summary, outcome("error"), outcome("skip"), outcome("todo"), '{"result":"fail"}']) {
    assert.throws(() => measuredMs(path, true, { ...pending, stdout }));
  }
  assert.throws(() => measuredMs(path, false, { ...run, error: new Error("ENOENT") }), /ENOENT/);
  assert.throws(() => measuredMs(path, false, { ...run, status: null, signal: "SIGTERM" }), /SIGTERM/);
  for (const times of ["", "0m1s 0m0s\n", "0m1s 0m0s\n0m1..2s 0m0s\n"]) {
    assert.throws(() => measuredMs(path, false, { ...run, output: [null, "", "", times] }), /times/);
  }
});

test("指定したコミットと手元を区別し、改名、ステージ済み、未追跡のテストを拾う", () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-changes-"));
  const root = join(tmp.path, "repo");
  const old = "dev/sub/old.test.ts", moved = "dev/sub/new name.test.ts", workflow = ".github/workflows/a.test.ts";
  createRepo(root, { base: { [old]: "", ".gitignore": "dev/ignored.test.ts\n" },
    change: { [workflow]: "", "src/a.test.ts": "", "fixtures/a.test.ts": "", "acceptance/run.ts": "" } });
  renameSync(join(root, old), join(root, moved));
  writeFileSync(join(root, path), "");
  writeFileSync(join(root, "dev/ignored.test.ts"), "");
  gitOutput(["add", "--", path], { cwd: root, env: { PATH: process.env.PATH, ...offlineGit } });
  const add = (path: string) => ({ path, before: false, after: true });
  assert.deepEqual(changedTests(root, "origin/main", "HEAD"), [add(workflow)]);
  assert.deepEqual(changedTests(root, "origin/main"), [add(workflow), add(path),
    { path: old, before: true, after: false }, add(moved)]);
  assert.equal(last(compare(root, ["HEAD", "HEAD"])), "検査の時間：0.0 CPU 秒（対象のテストに変更なし）。");
});

const files = { ".gitignore": "node_modules/\n.env\n", "package-lock.json": "{}", "package.json": '{"type":"module"}' };

test("実装待ちから合格に変わるファイルを両方のコピーで起動し、手元のファイルと依存を変更しない", () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-compare-"));
  const root = join(tmp.path, "repo");
  const file = "acceptance/SPEC-m8kt.one file.test.ts";
  const marker = "ledger/pending/SPEC-m8kt.cue";
  // Check the copy before registering the test. A failure here must never count as the pending assertion.
  const body = (value: string) => `import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
const value = readFileSync("value", "utf8");
assert.equal(value, "${value}");
assert.equal(existsSync(".env"), false);
const dep = "node_modules/marker";
assert.equal(realpathSync(dep), join(process.cwd(), dep));
const content = execFileSync(process.execPath, ["--permission", "--allow-fs-read=" + process.cwd(),
  "-e", "process.stdout.write(require('node:fs').readFileSync('node_modules/marker'))"], { encoding: "utf8" });
assert.equal(content, "original");
writeFileSync("value", "changed");
writeFileSync(dep, "changed");
test("implemented", () => assert.equal(value, "after"));
`;
  createRepo(root, { base: { ...files, [file]: body("before"), value: "before",
    "ledger/schema.cue": "package ledger\npending: {}\n", [marker]: 'package ledger\npending: "SPEC-m8kt": true\n' } });
  mkdirSync(join(tmp.path, "installed"));
  symlinkSync(join(tmp.path, "installed"), join(root, "node_modules"), "dir");
  const dependency = join(root, "node_modules/marker");
  writeFileSync(dependency, "original");
  writeFileSync(join(root, ".env"), "ignored");
  writeFileSync(join(root, file), body("after"));
  writeFileSync(join(root, "value"), "after");
  unlinkSync(join(root, marker));
  const output = compare(root, ["HEAD"]);
  assert.match(output, /SPEC-m8kt\.one file\.test\.ts：[\d.]+ → [\d.]+/);
  assert.match(last(output)!, /^検査の時間：.*（SPEC-m8kt /);
  assert.equal(readFileSync(join(root, "value"), "utf8"), "after");
  assert.equal(readFileSync(dependency, "utf8"), "original");
});

test("途中で終了したファイルがあれば、PR に貼る行を出さずに止まる", () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-unfinished-"));
  const root = join(tmp.path, "repo");
  createRepo(root, { base: files });
  mkdirSync(join(root, "node_modules"));
  mkdirSync(join(root, "dev"));
  writeFileSync(join(root, "dev/early.test.ts"), "process.exit(0);");
  const result = spawnSync(process.execPath, [join(import.meta.dirname, "tests-time.ts"), "HEAD"], {
    cwd: root, encoding: "utf8", timeout: 30_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /dev\/early\.test\.ts/);
  assert.equal(result.stdout, "");
});
