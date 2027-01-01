import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitOutput, offlineGit } from "./external/git.ts";
import { checkTasks } from "./github/check-tasks.ts";
import { createRepo } from "./issue-pr/output-diff.ts";
import { changedChecks, compare, measureChanges, measuredMs, report, taskMs } from "./tests-time.ts";

const path = "acceptance/SPEC-m8kt.linked-specs.test.ts";
const last = (text: string) => text.split("\n").at(-1);
const guidance = "増えた時間の扱いは、スキル pr-writing を参照してください。";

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

test("合計が 2 CPU 秒増えたときから短縮の欄を出し、ルールは pr-writing の 1 行だけで案内する", () => {
  const total = (before: number) => report([{ path, after: 3200 }, { path: "dev/b.test.ts", before }]);
  assert.doesNotMatch(total(1201), /ルール|同じ分の短縮/);
  assert.match(total(1201), /検査の時間：\+1\.999 CPU 秒/);
  const exact = total(1200);
  assert.equal(exact.split("\n").length, 4);
  assert.equal(exact.split("\n").at(-2), guidance);
  assert.doesNotMatch(exact, /ルール|M1|#498|#400|60 秒/);
  assert.equal(last(exact), "検査の時間：+2.0 CPU 秒（SPEC-m8kt +3.2、dev/b.test.ts -1.2）。同じ分の短縮：");
});

test("差が 2 CPU 秒以上のときだけ前後の順を入れ替えて測り直し、差が小さいほうを出す", () => {
  for (const [name, results, expected, order] of [
    ["1 回目だけ大きい", [[56_000, 60_890], [57_000, 56_700]], [57_000, 56_700], "前後後前"],
    ["2 回目のほうが大きい", [[1000, 3000], [1000, 5000]], [1000, 3000], "前後後前"],
    ["2 CPU 秒に届かない", [[1000, 2999]], [1000, 2999], "前後"],
    ["減った", [[9000, 1000]], [9000, 1000], "前後"],
  ] as const) {
    let called = "";
    const times = (side: "前" | "後") => () => {
      const ms = results[Math.floor(called.length / 2)][side === "前" ? 0 : 1];
      called += side;
      return new Map([[path, { ms, pending: false }]]);
    };
    const { rows, note } = measureChanges([{ path, before: true, after: true }], times("前"), times("後"));
    assert.deepEqual(rows, [{ path, before: expected[0], after: expected[1], pending: false }], name);
    assert.equal(called, order, name);
    assert.equal(note !== undefined, order.length === 4, name);
    if (name === "1 回目だけ大きい") assert.match(note!, /1 回目 \+4\.89、2 回目 -0\.3 CPU 秒/);
  }
});

test("GitHub の検査を足すと、名前と、別のジョブで並べるときの書き方を出す", () => {
  const added = report([{ path: "check:dev-tools", after: 171_400, task: true }, { path, before: 800, after: 700 }]);
  assert.match(added, /GitHub の検査 check:dev-tools：なし → 171\.4/);
  assert.match(added, /「同じ分の短縮：」を「別のジョブの時間：」に替え/);
  assert.equal(last(added), "検査の時間：+171.3 CPU 秒（check:dev-tools +171.4、SPEC-m8kt -0.1）。同じ分の短縮：");
  assert.doesNotMatch(report([{ path: "check:deps", after: 800, task: true }, { path, after: 7000 }]), /別のジョブ/);
  assert.doesNotMatch(report([{ path: "check:deps", after: 800, task: true }]), /短縮|別のジョブ/);
  assert.doesNotMatch(report([{ path: "check:ci", after: 5200, task: true }, { path, before: 9000, after: 4500 }]), /短縮|別のジョブ/);
});

const workflow = (...lines: string[]) => "jobs:\n" + lines.map((line, i) => `  job${i}: { runs-on: ubuntu-latest, ${line} }\n`).join("");
const steps = (command: string) => `steps: [{ uses: actions/checkout@v7 }, { run: mise run setup }, { run: "mise run ${command}" }]`;
const tasks = ({ ci, run = "", deps = "node deps.ts", node = "node --test" }: { ci: string[]; run?: string; deps?: string; node?: string }) => `[vars]
node_test = "${node}"
[tasks]
setup = "npm ci"
"check:deps" = "${deps}"
"check:lint" = "node lint.ts"
"check:types" = "tsc"
[tasks."check:tests"]
run = "{{vars.node_test}} 'dev/*.test.ts'"
[tasks."check:ci"]
depends = ${JSON.stringify(ci)}
${run}
[tasks.all-checks]
depends = ["check:ci", "check:lint", "check:types", "check:tests"]
`;

test("GitHub で動くようになった検査、動かなくなった検査、コマンドが変わった検査を拾い、手元だけの検査と、ジョブに分けただけの検査は拾わない", () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-tasks-"));
  const root = join(tmp.path, "repo");
  const check = ".github/workflows/check.yml";
  const one = workflow(steps("check:ci"));
  const matrix = workflow("strategy: { matrix: { task: [check:ci, check:tests] } }, " + steps("${{ matrix.task }}"));
  const before = tasks({ ci: ["check:deps", "check:types"] }).replace('"check:lint" = "node lint.ts"\n', "").replace('"check:lint", ', "");
  const after = { ci: ["check:deps"], deps: "node deps.ts --all", run: 'run = "node hook.ts"' };
  createRepo(root, { base: { [check]: one, "mise.toml": before }, change: { [check]: matrix, "mise.toml": tasks(after) } });
  const row = (path: string, before: boolean, after: boolean) => ({ path, before, after, task: true });
  assert.deepEqual(changedChecks(root, "HEAD^", "HEAD"), [row("check:deps", true, true), row("check:types", true, false),
    row("check:ci", false, true), row("check:tests", false, true)]);

  // 1 つのジョブの定義で動かしていた 2 つの検査を別のジョブに分け、共通のコマンドを変える。
  writeFileSync(join(root, check), workflow(steps("check:ci"), steps("check:tests")));
  writeFileSync(join(root, "mise.toml"), tasks({ ...after, node: "node --test --test-concurrency=1" }));
  assert.deepEqual(changedChecks(root, "HEAD"), [row("check:tests", true, true)]);
});

test("止めてあった検査を動かす条件に変えると、前は動いていなかった検査として拾う", () => {
  const before = (job: string) => changedTasks(job, 'if: false, steps: [{ run: "mise run check:deps" }]');
  const row = (before: boolean) => [{ path: "check:deps", before, after: true, task: true }];
  // ジョブの if、ステップの if、先に動くジョブの if の順。
  assert.deepEqual(before('if: true, steps: [{ run: "mise run check:deps" }]'), row(false));
  assert.deepEqual(before('if: false, steps: [{ if: "always()", run: "mise run check:deps" }]'), row(false));
  const needs = (condition: string) => [`if: ${condition}, steps: []`, 'needs: [job0], steps: [{ run: "mise run check:deps" }]'];
  assert.deepEqual(changedTasks(needs("true"), needs("false")), row(false));
  // 条件が同じなら拾わない。同じ検査を動かす場所が増え、条件が違えば拾う。
  assert.deepEqual(before('if: false, name: deps, steps: [{ run: "mise run check:deps" }]'), []);
  const twice = ['if: false, steps: [{ run: "mise run check:deps" }]', 'steps: [{ run: "mise run check:deps" }]'];
  assert.deepEqual(changedTasks(twice, twice[0]), row(false));
  assert.deepEqual(changedTasks([twice[0].replace("false", "true"), twice[1]], twice), row(false));
  // 動かなくなった検査は、消えた検査として拾う。
  assert.deepEqual(before("if: false, steps: []"), [{ path: "check:deps", before: true, after: false, task: true }]);
});

/** ジョブを before から after に変えたときに、拾う検査。 */
function changedTasks(after: string | string[], before: string | string[]) {
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-tasks-"));
  const root = join(tmp.path, "repo");
  const files = (jobs: string | string[]) => ({ ".github/workflows/check.yml": workflow(...[jobs].flat()), "mise.toml": tasks({ ci: [] }) });
  createRepo(root, { base: files(before), change: files(after) });
  return changedChecks(root, "HEAD^", "HEAD");
}

test("GitHub で動く検査を読み取れない書き方があれば、増えていないと取り違えずに、読めなかった所と読める書き方を出して止まる", () => {
  const check = workflow(steps("check:ci"), "steps: [{ run: '[[ \"${{ needs.a.result }}\" == success ]]' }]");
  const mise = tasks({ ci: ["check:deps"] });
  assert.deepEqual([...checkTasks(check, mise).keys()], ["setup", "check:deps"]);
  for (const line of ["mise run check:ci ::: check:lint", "mise run check:ci -- --all", "mise r check:ci", "mise check:ci", "node deps.ts", "[[ -f a ]] || node deps.ts",
    "[[ -f a ]] && mise run check:lint && [[ -f b ]]", "[[ -f a ]]; mise run check:lint; [[ -f b ]]", "[[ $(mise run check:lint) == ok ]]"]) {
    assert.throws(() => checkTasks(workflow(steps("check:ci").replace("mise run check:ci", line)), mise),
      ({ message }) => message.includes("check.yml から読み取れません：" + line) && message.includes("`mise run <名前>`"), line);
  }
  const ci = (text: string) => mise.replace('depends = ["check:deps"]', text);
  for (const [text, place] of [['file = "ci.sh"', "file"], ['extends = "base"', "extends"], ['run = "node a.ts"\ndepends_post = ["check:deps"]', "depends_post"],
    ['run = [{ task = "check:deps" }]', "run か depends"], ['run = "mise run check:deps"', "run か depends"], ['description = "検査"', "run か depends"]]) {
    assert.throws(() => checkTasks(check, ci(text)), ({ message }) => message.includes("check:ci の " + place) && message.includes("読める書き方は"), text);
  }
  assert.throws(() => checkTasks(check, tasks({ ci: ["check:typo"] })), /mise\.toml に check:typo がない/);
  const matrix = (text: string) => workflow(`strategy: { matrix: { ${text} } }, ${steps("${{ matrix.task }}")}`);
  assert.throws(() => checkTasks(matrix("name: [check:ci]"), mise), /matrix\.task/);
  assert.throws(() => checkTasks(matrix("task: [check:ci], include: [{ task: check:lint }]"), mise), /matrix\.task/);
  assert.throws(() => checkTasks(matrix("task: [check:ci], os: [a, b]"), mise), /matrix\.task/);
  assert.throws(() => checkTasks("jobs: { a: { uses: ./.github/workflows/b.yml } }\n", mise), /a の uses\n読める書き方は/);
  for (const [step, found] of [["uses: ./.github/actions/b", "uses: ./.github/actions/b"], ["run: mise run check:ci, shell: bash", "shell"]]) {
    assert.throws(() => checkTasks(workflow(`steps: [{ ${step} }]`), mise), ({ message }) => message.includes("ステップの " + found + "\n読める書き方は"), step);
  }
});

test("実装待ちだけ起動回数の記入欄に替え、ほかのテストの増減も残す", () => {
  const output = report([{ path, after: 900, pending: true }, { path: "dev/a.test.ts", before: 450 }]);
  assert.match(output, /なし → 0\.9（\+0\.9 CPU 秒）/);
  assert.equal(output.split("\n").at(-2), guidance);
  assert.equal(last(output), "検査の時間：見積もり + CPU 秒（SPEC-m8kt 起動 回、dev/a.test.ts -0.45）。同じ分の短縮：");
});

test("times の子プロセスの行を使い、起動エラーや途中終了を実装待ちの失敗と取り違えない", () => {
  const summary = JSON.stringify({ file: path });
  const outcome = (result: string) => JSON.stringify({ result }) + "\n" + summary;
  const run = { status: 0, signal: null, stdout: outcome("pass"), stderr: "0m9s 0m9s\n",
    output: [null, "", "", "0m0.001s 0m0.002s\n1m2.345s 2m3.005s\n"] };
  assert.equal(measuredMs(path, false, run), 185_350);
  // 落ちた検査は途中で終わることがあり、本当の時間より短く出る。
  assert.equal(taskMs(run), 185_350);
  assert.throws(() => taskMs({ ...run, status: 1 }), /検査が終了コード 1/);
  assert.throws(() => taskMs({ ...run, status: null, signal: "SIGTERM" }), /SIGTERM/);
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
  assert.deepEqual(changedChecks(root, "origin/main", "HEAD"), [add(workflow)]);
  assert.deepEqual(changedChecks(root, "origin/main"), [add(workflow), add(path),
    { path: old, before: true, after: false }, add(moved)]);
  assert.equal(last(compare(root, ["HEAD", "HEAD"])), "検査の時間：0.0 CPU 秒（対象のテストに変更なし）。");
});

const files = { ".gitignore": "node_modules/\n.env\n", "package-lock.json": "{}", "package.json": '{"type":"module"}' };

test("印だけの追加・削除でも同じ ID のテストを両側で測り、比較先が実装待ちなら見積もりを促す", () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-marker-"));
  const root = join(tmp.path, "repo");
  const file = "acceptance/sub/SPEC-7dhv.unjudged-edit.test.ts";
  const marker = "ledger/pending/SPEC-7dhv.cue";
  const editedMarker = "ledger/pending/SPEC-m8kt.cue";
  const other = "acceptance/REQ-0001.other.test.ts";
  const removed = "acceptance/REQ-0001.old.test.ts";
  const added = "acceptance/REQ-0001.new.test.ts";
  createRepo(root, { base: {
    ...files, "ledger/schema.cue": "package ledger\npending: {}\n", [path]: "", [other]: "", [removed]: "",
    [editedMarker]: 'package ledger\npending: "SPEC-m8kt": true\n',
    [file]: `import { existsSync } from "node:fs";
import { test } from "node:test";
test("guard", () => { if (existsSync("${marker}")) throw new Error("pending"); });`,
  }, change: { [marker]: 'package ledger\npending: "SPEC-7dhv": true\n' } });
  mkdirSync(join(root, "node_modules"));
  const both = { path: file, before: true, after: true };
  assert.deepEqual(changedChecks(root, "HEAD", "origin/main"), [both]);
  unlinkSync(join(root, marker));
  writeFileSync(join(root, editedMarker), "// コメントだけの変更では測らない\n", { flag: "a" });
  assert.deepEqual(changedChecks(root, "HEAD"), [both]);
  writeFileSync(join(root, "ledger/pending/REQ-0001.cue"), 'package ledger\npending: "REQ-0001": true\n');
  unlinkSync(join(root, removed));
  writeFileSync(join(root, added), "");
  assert.deepEqual(changedChecks(root, "origin/main").sort((a, b) => a.path.localeCompare(b.path)), [
    { path: added, before: false, after: true }, { path: removed, before: true, after: false },
    { path: other, before: true, after: true },
  ]);
  const output = compare(root, ["origin/main", "HEAD"]);
  assert.match(output, /SPEC-7dhv\.unjudged-edit\.test\.ts：[\d.]+ → [\d.]+/);
  assert.match(output, /途中で止まった値なので、起動の回数 × 0\.4 で見積もってください/);
  assert.equal(last(output), "検査の時間：見積もり + CPU 秒（SPEC-7dhv 起動 回）。同じ分の短縮：");
});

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
execFileSync("mise", ["which", "cue"], { stdio: "pipe", env: { ...process.env, MISE_AUTO_INSTALL: "false", MISE_OFFLINE: "true" } });
writeFileSync("value", "changed");
writeFileSync(dep, "changed");
test("implemented", () => assert.equal(value, "after"));
`;
  const check = (...depends: string[]) => `[tasks.setup]
run = "true"
[tasks."check:new"]
run = "true"
[tasks."check:ci"]
depends = ${JSON.stringify(depends)}
`;
  const version = execFileSync("mise", ["current", "cue"], { cwd: join(import.meta.dirname, ".."), encoding: "utf8" }).trim();
  const mise = `[env]\nCHECK = "1"\n[tools]\ncue = "${version}"\n`;
  createRepo(root, { base: { ...files, [file]: body("before"), value: "before", "mise.toml": mise + check(),
    ".github/workflows/check.yml": workflow(steps("check:ci")),
    "ledger/schema.cue": "package ledger\npending: {}\n", [marker]: 'package ledger\npending: "SPEC-m8kt": true\n' } });
  mkdirSync(join(tmp.path, "installed"));
  symlinkSync(join(tmp.path, "installed"), join(root, "node_modules"), "dir");
  const dependency = join(root, "node_modules/marker");
  writeFileSync(dependency, "original");
  writeFileSync(join(root, ".env"), "ignored");
  writeFileSync(join(root, file), body("after"));
  writeFileSync(join(root, "value"), "after");
  writeFileSync(join(root, "mise.toml"), mise + check("check:new"));
  unlinkSync(join(root, marker));
  const output = compare(root, ["HEAD"]);
  assert.match(output, /SPEC-m8kt\.one file\.test\.ts：[\d.]+ → [\d.]+/);
  assert.doesNotMatch(output, /見積もり|起動 回/);
  assert.match(last(output)!, /^検査の時間：.*（SPEC-m8kt [^、]+、check:new [+\d.]+）/);
  assert.match(output, /GitHub の検査 check:new：なし → \d/);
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
