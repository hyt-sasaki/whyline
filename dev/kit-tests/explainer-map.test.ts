import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { checksLevel, figure } from "../../apm/.apm/skills/whyline-explainer/scripts/figure.ts";
import { map, places } from "../../apm/.apm/skills/whyline-explainer/scripts/map.ts";
import { headings, weakened, type Change, type Weakened } from "../../apm/.apm/skills/whyline-explainer/scripts/weakened.ts";

const where = places([], ["tools"]);
const file = "dev/a.test.ts";
const source = `import assert from "node:assert/strict";
import { test } from "node:test";
import { run } from "./a.ts";
const cases = [["a", 1], ["b", 2]];
test("足し算", () => {
  assert.equal(run(1), 2);
});
test("外側", async t => {
  await t.test("内側", () => { assert.match(run("x"), /^x$/); });
});
for (const [name, value] of cases) test(\`例 \${name}\`, () => { assert.equal(run(name), value); });
`;
const swap = (from: string, to: string) => {
  assert.ok(source.includes(from), from);
  return source.replace(from, to);
};
const found = (changes: Record<string, Change>) =>
  Object.fromEntries(Object.entries(weakened(new Map(Object.entries(changes)), where)).filter(([key, items]) => key in headings && items.length).map(([key, items]) => [key, items.map(({ text }) => text)]));
/** 「検査」の段の HTML と、列ごとの名前。 */
function checks(changes: Map<string, Change>) {
  const { html } = figure(changes.keys(), { checks: () => checksLevel(changes, [], weakened(changes, where), where), decisions: () => ({ line: "" }) });
  return { html, gone: side(html, "gone"), changed: side(html, "changed"), added: side(html, "added") };
}
const side = (html: string, name: string) => [...html.matchAll(new RegExp(`<div class="item ${name}"><b>.*?</small>`, "g"))]
  .flatMap(([item]) => [...item.matchAll(/<span>(.*?)<\/span>/g)].map(([, text]) => text));
const edited = (after: string) => found({ [file]: { before: source, after } });
const all = [["足し算", 3], ["外側", 3], ["外側 > 内側", 1], ["`例 ${name}`", 1]].map(([name, lines]) => `${file}「${name}」（${lines} 行）`);
const here = (name: string, flag = "") => [`${file}「${name}」${flag}`];

test("検査を弱める変更は、どの書き方でも、ファイルとテストの名前を省かずに並べる", async t => {
  const cases: [string, Record<string, string[]>, Partial<Record<keyof Weakened, string[]>>][] = [
    ["test.skip にする", edited(swap('test("足し算"', 'test.skip("足し算"')), { skipped: here("足し算", "（skip、3 行）") }],
    ["オプションで飛ばす", edited(swap('"足し算", ()', '"足し算", { skip: true }, ()')),
      { skipped: here("足し算", "（skip、3 行）"), changed: here("足し算") }],
    ["中で t.skip() を呼ぶ", edited(swap("await t.test", "t.skip(); await t.test")),
      { skipped: here("外側", "（skip、3 行）"), changed: here("外側") }],
    ["ほかを飛ばす only を付ける", edited(swap('test("足し算"', 'test.only("足し算"')), { skipped: here("足し算", "（only、3 行）") }],
    ["飛ばしたテストを足す", edited(source + 'test.todo("あとで");\n'), { skipped: here("あとで", "（todo、1 行）") }],
    ["途中で return する", edited(swap("  assert.equal(run(1)", "  return;\n  assert.equal(run(1)")), { changed: here("足し算") }],
    ["文字列の中の空白だけを変える", edited(swap('run("x")', 'run("x ")')), { changed: here("外側") }],
    ["中のテストを消す", edited(swap('await t.test("内側", () => { assert.match(run("x"), /^x$/); });', "")),
      { deletedTests: here("外側 > 内側", "（1 行）"), changed: here("外側") }],
    ["例を 1 行消す", edited(swap(', ["b", 2]', "")), { shared: [file] }],
    ["ファイルの初めで終わらせる", edited(swap("const cases", "process.exit(0);\nconst cases")), { shared: [file] }],
    ["assert を別のものに替える", edited(swap('"node:assert/strict"', '"./fake.ts"')),
      { shared: [`${file}（assert の import の相手を node:assert/strict から dev/fake.ts に）`] }],
    ["assert の関数を、同じ名前のまま緩いものに替える", found({ [file]: {
      before: 'import { deepStrictEqual as equal } from "node:assert";\n', after: 'import { deepEqual as equal } from "node:assert";\n',
    } }), { shared: [`${file}（equal の import の相手を node:assert の deepStrictEqual から node:assert の deepEqual に）`] }],
    ["文字列の中の、記号の隣の空白を変える", found({ [file]: {
      before: 'test("値", () => { assert.equal(run(), "a ,b"); });\n', after: 'test("値", () => { assert.equal(run(), "a,b"); });\n',
    } }), { changed: here("値") }],
    ["正規表現の中の空白だけを変える", found({ [file]: { before: 'test("値", () => { assert.doesNotMatch(run(), /git push /); });\n', after: 'test("値", () => { assert.doesNotMatch(run(), /git push  /); });\n' } }), { changed: here("値") }],
    ["名前を受け取らない import を足す", edited(swap("const cases", 'import "./stub.ts";\nconst cases')),
      { shared: [`${file}（import "dev/stub.ts" を足した）`] }],
    ["名前を受け取らない import を消す", found({ [file]: { before: 'import "./setup.ts";\n' + source, after: source } }),
      { shared: [`${file}（import "dev/setup.ts" を消した）`] }],
    ["題名だけを変える", edited(swap('"足し算"', '"たし算"')), { deletedTests: here("足し算", "（題名だけを「たし算」に変えた）") }],
    ["ファイルを消す", found({ [file]: { before: source } }), {
      deletedFiles: [`${file}（11 行）`],
      deletedTests: all,
    }],
    ["動かない名前に変える", found({ [file]: { before: source }, "dev/a.ts": { after: source } }), {
      deletedFiles: [`${file}（dev/a.ts に移した）`],
      deletedTests: all,
    }],
    ["別のファイルに移して中身を変える", found({
      [file]: { before: source }, "dev/b.test.ts": { after: swap("run(1), 2", "2, 2") },
    }), { deletedFiles: [`${file}（11 行）`], changed: ["dev/b.test.ts「足し算」"] }],
    ["別のファイルに移して、assert を緩いものに替える", found({
      [file]: { before: source }, "dev/c/b.test.ts": { after: swap('"node:assert/strict"', '"node:assert"').replace("./a.ts", "../a.ts") },
    }), { deletedFiles: [`${file}（11 行）`], changed: ["足し算", "外側", "`例 ${name}`"]
      .map(name => `dev/c/b.test.ts「${name}」（assert の import の相手を node:assert/strict から node:assert に）`) }],
    ["別のファイルに移して、初めに終わらせる", found({
      [file]: { before: source }, "dev/b.test.ts": { after: swap("const cases", "process.exit(0);\nconst cases") },
    }), { deletedFiles: [`${file}（11 行）`], shared: ["dev/b.test.ts"] }],
    ["違反の例を消す", found({ "tests/data/bad.json": { before: "{}\n" } }), { deletedFiles: ["tests/data/bad.json（1 行）"] }],
    ["共通の準備を変える", found({ "acceptance/run.ts": { before: "a", after: "b" }, "spec/help.js": { before: "<a/>", after: "<b/>" } }),
      { shared: ["acceptance/run.ts", "spec/help.js"] }],
    ["受け入れテストを .gitignore に足す", found({ ".gitignore": { before: "dist/\n", after: "dist/\n# 説明\nacceptance/*.test.ts\n" } }),
      { ignored: ["acceptance/*.test.ts（.gitignore）"] }],
    [".gitignore の例外を消す", found({ ".gitignore": { before: "*.ts\n!dev/*.test.ts\n", after: "*.ts\n" } }),
      { ignored: ["消した !dev/*.test.ts（.gitignore）"] }],
    ["題名を変えて飛ばす", edited(swap('test("足し算"', 'test.skip("たし算"')),
      { deletedTests: here("足し算", "（題名だけを「たし算」に変えた）"), skipped: here("たし算", "（skip、3 行）") }],
    ["同じ題名のテストを 2 つのファイルに足し、片方を飛ばす", found({
      "dev/b.test.ts": { after: 'test.skip("同じ", () => {});\n' }, "dev/c.test.ts": { after: 'test("同じ", () => {});\n' },
    }), { skipped: ["dev/b.test.ts「同じ」（skip、1 行）"] }],
    ["実装待ちの印を足す", found({ "ledger/pending/SPEC-0001.cue": { after: "" } }), { pending: ["SPEC-0001"] }],
    ["CI、動かす検査、型の設定と、渡した場所の検査のコードを変える、消す", found({
      ".github/workflows/check.yml": { before: "a", after: "b" }, "mise.toml": { before: "a", after: "b" }, "packages/a/tsconfig.json": { before: "a", after: "b" }, "tools/check.py": { before: "a" },
    }), { settings: [".github/workflows/check.yml", "mise.toml", "packages/a/tsconfig.json", "tools/check.py"] }],
    ["頭の 1 文字で飛ばす", found({ "src/b_test.js": { before: 'it("a", f); describe("b", f);\n', after: 'xit("a", f); fdescribe("b", f);\n' } }),
      { skipped: ["src/b_test.js「a」（skip、1 行）", "src/b_test.js「b」（only、1 行）"] }],
  ];
  for (const [name, actual, expected] of cases) await t.test(name, () => assert.deepEqual(actual, expected));
});

test("コメント、字下げ、足しただけのテスト、移しただけのテスト、テストではないコードは、弱めた検査に入れない", () => {
  const tidy = swap("  assert.equal(run(1), 2);", "    // 説明\n    assert.equal(\n      run(1), 2);");
  assert.deepEqual(edited(tidy + 'test("引き算", () => { assert.equal(run(0), /a/.test("a")); });\n'), {});
  assert.deepEqual(found({ [file]: { before: source }, "dev/b.test.ts": { after: source } }), { deletedFiles: [`${file}（dev/b.test.ts に移した）`] });
  assert.deepEqual(found({ "src/a.ts": { before: "a", after: "b" }, "src/latest.ts": { before: "a", after: "b" }, "ledger/pending/SPEC-0001.cue": { before: "" } }), {});
});

test("要点の図の枠は、消した、飛ばした、隠した検査の名前を「なくなる」に全部並べ、移しただけのものは「変わる」に入れる", () => {
  const gone = Array.from({ length: 30 }, (_, i) => `dev/gone${i}.test.ts`);
  const changes = new Map<string, Change>([
    ...gone.map((path, i): [string, Change] => [path, { before: `test("題名 ${i}", () => {});\n` }]),
    [file, { before: source, after: swap('test("足し算"', 'test.skip("足し算"').replace('"外側"', '"外がわ"') }],
    ["dev/old.test.ts", { before: 'test("移す", () => { run(); });\n' }], ["dev/new.test.ts", { after: 'test("移す", () => { run(); });\n' }],
    [".gitignore", { before: "", after: "acceptance/<a>.test.ts\n" }],
    ["tools/a.rq", { before: "a" }],
  ]);
  // 動かない場所に移したテストは、消したのと同じ。
  const unused = [["dev/away.test.ts", "docs/away.ts"], ["tests/a/fail.json", "docs/fail.json"]];
  for (const [from, to] of unused) changes.set(from, { before: `// ${from}\n` }).set(to, { after: `// ${from}\n` });
  const found = checks(changes);
  assert.deepEqual(found.gone.sort(), [...gone.map(path => `${path}（1 行）`), `${file}「足し算」（skip、3 行）`, "acceptance/&lt;a&gt;.test.ts（.gitignore）", "tools/a.rq",
    ...unused.map(([from, to]) => `${from}（${to} に移した）`)].sort());
  assert.match(found.html, /移したファイル、題名だけを変えたテスト：3 件/);
  assert.doesNotMatch(found.html, /消した・飛ばした・隠したテスト：なし/);
  assert.match(found.html, /この図にないファイル：2（docs\/away\.ts、docs\/fail\.json）</);
});

test("要点の図の枠は、足したテスト、中身を変えたテスト、消した設定を別の列に分け、どの段にも入らないファイルを最後に並べる", () => {
  const found = checks(new Map<string, Change>([
    [file, { before: source, after: swap("/^x$/", "/^y$/") + 'test("引き算", async t => { await t.test("中", () => {}); });\n' }],
    ["b.test.ts", { after: 'test("新しい", () => {});\n' }], ["c.test.ts", { before: "// 前\n", after: "// 後\n" }],
    ["tools/a.ts", { before: "a", after: "b" }], ["tools/new.ts", { after: "a" }], ["spec/help.js", { before: "a", after: "b" }], ["ledger/pending/REQ-0001.cue", { after: "" }], ["src/<a>.ts", { before: "a", after: "b" }],
  ]));
  assert.deepEqual([found.gone, found.changed, found.added], [[], [`${file}「外側」`, "spec/help.js", "REQ-0001", "tools/a.ts"], ["b.test.ts", `${file}「引き算」`, "tools/new.ts"]]);
  assert.match(found.html, /消した・飛ばした・隠したテスト：なし</);
  assert.match(found.html, /この図にないファイル：2（c\.test\.ts、src\/&lt;a&gt;\.ts）</);
});

function repository(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-explainer-map-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=t", "-c", "user.email=t@example.invalid",
    "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  // コマンドは、動かした場所のリポジトリを読む。
  const cwd = process.cwd();
  process.chdir(dir);
  t.after(() => process.chdir(cwd));
  return (files: Record<string, string | null>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(path), { recursive: true });
      if (text === null) rmSync(path);
      else writeFileSync(path, text);
    }
    git("add", "-A");
    git("commit", "-qm", "x");
  };
}
/** 段ごとの、名前に付いた印と中身。 */
const levelsOf = (html: string) => Object.fromEntries([...html.matchAll(/<div class="level([^"]*)"><b>(.*?)<\/b>(?:<small>.*?<\/small>)?<div>([^]*?)<\/div><\/div>(?=\n<div class="level|\n<p class="rest">)/g)]
  .map(([, mark, name, body]) => [name, { mark: mark.trim(), body }]));

test("要件と決定は、足した、変えた、消した ID と、外れた実装待ちの印を出す。機械で分からない段は、書く所だと示す", (t) => {
  const commit = repository(t);
  const ledger = (nodes: Record<string, string>) => `package ledger\nnodes: ${JSON.stringify(Object.fromEntries(Object.entries(nodes).map(([id, statement]) => [id, { statement }])))}\n`;
  commit({ "ledger/reqs.cue": ledger({ "REQ-0001": "前", "REQ-0002": "同じ", "REQ-0003": "消す" }), "ledger/pending/REQ-0002.cue": "package ledger\n", "a.test.ts": "" });
  commit({ "ledger/reqs.cue": ledger({ "REQ-0001": "後", "REQ-0002": "同じ", "REQ-0004": "足す" }), "ledger/pending/REQ-0002.cue": null });
  const { html, checks, unread } = map("HEAD~", "HEAD");
  assert.deepEqual({ checks, unread }, { checks: { tests: 1, settings: 0, found: {} }, unread: [] });
  const levels = levelsOf(html);
  assert.deepEqual(Object.keys(levels), ["インターフェース", "動き", "検査", "要件と決定"]);
  for (const name of ["インターフェース", "動き"]) assert.match(levels[name].body, /差分を読んで、3 列を書く/);
  assert.deepEqual(levels["検査"], { mark: "", body: "変わらない（テストのファイル 1、検査の設定とコード 0）" });
  const { mark, body } = levels["要件と決定"];
  assert.equal(mark, "touched");
  assert.deepEqual(["gone", "changed", "added"].map(name => side(body, name)), [["REQ-0003"], ["REQ-0001", "REQ-0002"], ["REQ-0004"]]);
  assert.match(html, /この図にないファイル：0</);

  commit({ "ledger/reqs.cue": "nodes: {" });
  const broken = map("HEAD~", "HEAD");
  assert.match(broken.unread.join(), /^要件と決定: ledger\/ を読めません/);
  assert.match(levelsOf(broken.html)["要件と決定"].body, /比べられない/);
  assert.match(levelsOf(broken.html)["検査"].body, /^変わらない/);
});

test("テストを見つけられなければ 0 件とせず、場所を渡すと数える。JavaScript と TypeScript のほかは、飛ばしたかを読めないと示す", (t) => {
  const commit = repository(t);
  commit({ "a.py": "", "checks/one.py": "def test_one(): pass\n", "ci/run.sh": "a" });
  commit({ "checks/one.py": "def test_one(): skip()\n", "ci/run.sh": "b" });
  const missing = map("HEAD~", "HEAD");
  assert.match(levelsOf(missing.html)["検査"].body, /テストを見つけられない.*--tests/);
  assert.doesNotMatch(missing.html, /テストのファイル 0|隠したテスト：なし/);
  assert.equal(levelsOf(missing.html)["要件と決定"].body, "書く場所がない");
  const { html, checks } = map("HEAD~", "HEAD", ["checks"], ["./ci/"]);
  assert.deepEqual({ tests: checks.tests, settings: checks.settings }, { tests: 1, settings: 1 });
  const { body } = levelsOf(html)["検査"];
  assert.match(body, /飛ばしていないかは、差分で確かめる/);
  assert.deepEqual(side(body, "changed"), ["checks/one.py", "ci/run.sh"]);
  assert.doesNotMatch(body, /隠したテスト：なし/);
});

test("テストと検査の設定を、よくある名前で見分ける", () => {
  const { test: isTest, setting } = places([], []);
  for (const path of ["test/a.py", "src/__tests__/a.js", "a.spec.tsx", "pkg/a_test.go", "tests/test_a.py", "test_a.py", "acceptance/a.sh"]) assert.ok(isTest(path), path);
  for (const path of ["src/latest.ts", "contest/a.py", "src/test.ts", "attest_a.py"]) assert.ok(!isTest(path), path);
  for (const path of [".github/workflows/a.yml", "package.json", "a/tsconfig.json", "mise.toml"]) assert.ok(setting(path), path);
  for (const path of ["tests/package.json", "src/my-package.json"]) assert.ok(!setting(path), path);
});
