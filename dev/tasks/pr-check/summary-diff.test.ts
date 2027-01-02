import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitOutput } from "../../modules/external/git.ts";
import { createRepo } from "./output-diff.ts";
import { readSource } from "./source.ts";
import { compareEntries, type Entries } from "./interface.ts";
import { behaviorLevel, checksLevel, decisionsLevel, interfaceLevel, map } from "./map.ts";
import { display, headings, weakened, type Change, type Weakened } from "./weakened.ts";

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
  Object.fromEntries(Object.entries(weakened(new Map(Object.entries(changes)))).filter(([key, items]) => key in headings && items.length).map(([key, items]) => [key, items.map(({ text }) => text)]));
/** 図の HTML と、列ごとの名前。渡さない段は、変わらない段にする。 */
function columns(changes: Map<string, Change>, readers: Partial<Parameters<typeof map>[1]>) {
  const none = () => ({ unchanged: "0 件" });
  const html = map(changes.keys(), { interface: none, behavior: none, checks: none, decisions: none, ...readers });
  const side = (name: string) => [...html.matchAll(new RegExp(`<div class="item ${name}"><b>.*?</small>`, "g"))].flatMap(([item]) => [...item.matchAll(/<span>(.*?)<\/span>/g)].map(([, text]) => text));
  return { html, gone: side("gone"), changed: side("changed"), added: side("added") };
}
const checks = (changes: Map<string, Change>) => columns(changes, { checks: () => checksLevel(changes, [], weakened(changes)) });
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
      settings: ["dev/a.ts"],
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
    ["違反の例を消す", found({ "fixtures/SPEC-0001/bad.json": { before: "{}\n" } }), { deletedFiles: ["fixtures/SPEC-0001/bad.json（1 行）"] }],
    ["共通の準備を変える", found({ "acceptance/run.ts": { before: "a", after: "b" }, "test-support/run.ts": { before: "a", after: "b" } }),
      { shared: ["acceptance/run.ts", "test-support/run.ts"] }],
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
    ["import の向きの検査を緩める", found({ ".dependency-cruiser.ts": { before: "a", after: "b" } }), { settings: [".dependency-cruiser.ts"] }],
    ["動かす検査を減らす", found({ "mise.toml": { before: "a", after: "b" } }), { settings: ["mise.toml"] }],
    ["検査のスクリプトを緩める、消す", found({
      "dev/tasks/lint/check-lint-suppressions.ts": { before: "if (now > base) fail();\n", after: "if (now > base + 10) fail();\n" }, "dev/modules/external/test-time.sh": { before: "a" },
    }), { settings: ["dev/tasks/lint/check-lint-suppressions.ts", "dev/modules/external/test-time.sh"] }],
    ["自動マージの判断に使う関数を変える", found({ "dev/modules/merge/turn.ts": { before: "a", after: "b" } }), { settings: ["dev/modules/merge/turn.ts"] }],
  ];
  for (const [name, actual, expected] of cases) await t.test(name, () => assert.deepEqual(actual, expected));
});

test("コメント、字下げ、足しただけのテスト、移しただけのテスト、テストではないコードは、弱めた検査に入れない", () => {
  const tidy = swap("  assert.equal(run(1), 2);", "    // 説明\n    assert.equal(\n      run(1), 2);");
  assert.deepEqual(edited(tidy + 'test("引き算", () => { assert.equal(run(0), /a/.test("a")); });\n'), {});
  assert.deepEqual(found({ [file]: { before: source }, "dev/b.test.ts": { after: source } }), { deletedFiles: [`${file}（dev/b.test.ts に移した）`] });
  assert.deepEqual(found({ "src/a.ts": { before: "a", after: "b" }, "dev/tasks/dashboard/html.ts": { before: "a", after: "b" }, "ledger/pending/SPEC-0001.cue": { before: "" } }), {});
});

test("要点の図の枠は、消した、飛ばした、隠した検査の名前を「なくなる」に全部並べ、移しただけのものは「変わる」に入れる", () => {
  const gone = Array.from({ length: 30 }, (_, i) => `dev/kit-tests/gone${i}.test.ts`);
  const changes = new Map<string, Change>([
    ...gone.map((path, i): [string, Change] => [path, { before: `test("題名 ${i}", () => {});\n` }]),
    [file, { before: source, after: swap('test("足し算"', 'test.skip("足し算"').replace('"外側"', '"外がわ"') }],
    ["dev/old.test.ts", { before: 'test("移す", () => { run(); });\n' }], ["dev/new.test.ts", { after: 'test("移す", () => { run(); });\n' }],
    [".gitignore", { before: "", after: "acceptance/<a>.test.ts\n" }],
    ["rules/a.rq", { before: "a" }],
  ]);
  // 動かない場所に移したテストは、消したのと同じ。
  const unused = [["dev/kit-tests/away.test.ts", "docs/away.test.ts"], ["fixtures/a/fail.cue", "docs/fail.cue"]];
  for (const [from, to] of unused) changes.set(from, { before: `// ${from}\n` }).set(to, { after: `// ${from}\n` });
  const found = checks(changes);
  assert.deepEqual(found.gone.sort(), [...gone.map(path => `${path}（1 行）`), `${file}「足し算」（skip、3 行）`, "acceptance/&lt;a&gt;.test.ts（.gitignore）", "rules/a.rq",
    ...unused.map(([from, to]) => `${from}（${to} に移した）`)].sort());
  assert.match(found.html, /移したファイル、題名だけを変えたテスト：3 件/);
  assert.doesNotMatch(found.html, /消した・飛ばした・隠したテスト：なし/);
  assert.match(found.html, /この図にないファイル：1（docs\/fail\.cue）</);
});

test("要点の図の枠は、足したテスト、中身を変えたテスト、消した設定を別の列に分け、どの段にも入らないファイルを最後に並べる", () => {
  const path = ".github/workflows/a.test.ts";
  const found = checks(new Map<string, Change>([
    [path, { before: source, after: swap('test("足し算"', 'run("足し算"').replace("/^x$/", "/^y$/") + 'test("引き算", async t => { await t.test("中", () => {}); });\n' }],
    ["dev/b.test.ts", { after: 'test("新しい", () => {});\n' }], ["dev/c.test.ts", { before: "// 前\n", after: "// 後\n" }],
    ["dev/a.ts", { before: "a", after: "b" }], ["dev/new.ts", { after: "a" }], ["ledger/pending/REQ-0001.cue", { after: "" }], ["docs/<a>.md", { before: "a", after: "b" }],
  ]));
  assert.deepEqual([found.gone, found.changed, found.added], [
    [`${path}「足し算」（3 行）`],
    [`${path}「外側」`, path, "REQ-0001", path, "dev/a.ts"],
    ["dev/b.test.ts", `${path}「引き算」`, "dev/new.ts"],
  ]);
  assert.match(found.html, /この図にないファイル：2（dev\/c\.test\.ts、docs\/&lt;a&gt;\.md）</);
  const settings = checks(new Map<string, Change>([["rules/a.rq", { before: "a" }]]));
  assert.match(settings.html, /消した・飛ばした・隠したテスト：なし<.*\n<div class="item gone"><b>消した検査の設定とコード：1 件/);
  assert.match(settings.html, /この図にないファイル：0</);
});

test("要点の図の枠は、コマンド、利用者に渡すファイル、要件と決定を、なくなる、変わる、増えるに分けて名前を出す", () => {
  const entries = (items: Record<string, string>): Entries => new Map(Object.entries(items));
  const all = (found: ReturnType<typeof columns>) => [found.gone, found.changed, found.added];
  const change = new Map<string, Change>([["rules/gone.rq", { before: "a" }], ["rules/kept.rq", { before: "a", after: "b" }], ["rules/new.rq", { after: "a" }]]);
  const sent = new Map([...change.keys()].map(path => [path, `${path}（1 行）`]));
  const tasks = compareEntries(entries({ "コマンド a": "1", "コマンド b": "1" }), entries({ "コマンド b": "2", "コマンド c": "1" }));
  const found = columns(change, { interface: () => interfaceLevel(tasks, ["コマンド b", "コマンド c"], sent, change) });
  assert.deepEqual(all(found), [["コマンド a", "rules/gone.rq（1 行）"], ["コマンド b", "rules/kept.rq（1 行）"], ["コマンド c", "rules/new.rq（1 行）"]]);
  assert.match(found.html, /この図にないファイル：0</);

  const ledger = new Map<string, Change>([["ledger/reqs.cue", { before: "REQ-0001 REQ-0002", after: "REQ-0002 DEC-0003" }], ["ledger/goals.cue", { before: "a", after: "b" }], ["ledger/pending/SPEC-0004.cue", { before: "" }]]);
  const [before, after] = [entries({ "REQ-0001 の statement": "消す", "REQ-0002 の statement": "前" }), entries({ "REQ-0002 の statement": "後", "DEC-0003 の text": "足す" })];
  const nodes = columns(ledger, { decisions: () => decisionsLevel(compareEntries(before, after), [...before.keys()], [...after.keys()], ["SPEC-0004"], ledger) });
  assert.deepEqual(all(nodes), [["REQ-0001"], ["REQ-0002", "SPEC-0004"], ["DEC-0003"]]);
  assert.match(nodes.html, /この図にないファイル：1（ledger\/goals\.cue）</);

  const types = compareEntries(entries({ "src/a.ts の x": "1", "src/a.ts の y": "1" }), entries({ "src/a.ts の y": "2", "src/b.ts の z": "1", "src/b.ts の w": "1" }));
  const src = new Map<string, Change>(["src/a.ts", "src/b.ts", "src/c.ts"].map(path => [path, { before: "a", after: "b" }]));
  const { html } = columns(src, { behavior: () => behaviorLevel(types, 3) });
  assert.deepEqual([...html.matchAll(/<span class="side (\w+)">.*?src\/ の関数と型：(\d) 件/g)].map(([, side, count]) => side + count), ["gone1", "changed1", "added2"]);
  assert.match(html, /この図にないファイル：1（src\/c\.ts）</);
});

test("合否を決めるコードは、一覧に載せない表示と集計のコードを import しない", () => {
  const files = gitOutput(["ls-files", "--", "dev/*.ts", ".github/*.ts"]).split("\n").filter(path => path && !/\.test\.ts$|fixture/.test(path));
  const used = files.filter(path => !display.test(path)).flatMap(path => {
    const { imports, effects } = readSource(path, readFileSync(path, "utf8"));
    return [...imports.values(), ...effects].filter(from => display.test(from.split(" ")[0])).map(from => `${path} → ${from}`);
  });
  assert.deepEqual(used, [], "使う側を表示だけのコードに移すか、weakened.ts の display から外してください。");
});

test("summary:diff は、公開する形、コマンド、要件の前後を出し、関数の中身だけの変更は出さない。読めない所は「比べられない」と出し、ほかの所は比べる", () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-summary-"));
  const root = join(tmp.path, "repo");
  const ledger = (statement: string) => `package ledger\nnodes: "REQ-0001": {kind: "Req", statement: "${statement}"}\n`;
  const marker = "ledger/pending/REQ-0001.cue";
  const main = (usage: string) => `console.error("${usage}");\nprocess.exitCode = 2;\n`;
  const input = (type: string) => `import type { ${type} as Input } from "node:fs";\nexport function size(value: Input) { return String(value.size); }\n`;
  const author = ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid"];
  createRepo(root, {
    base: {
      "ledger/reqs.cue": ledger("前の文"),
      [marker]: "package ledger\n",
      "src/main.ts": main("cannot evaluate: Usage: whyline init | whyline check"),
      "src/a.ts": "export function kept(a: number) { return a; }\nexport function grown(a: string) { return a; }\nexport const gone = 1;\n",
      "src/b.ts": input("Stats"),
      "src/c.ts": 'export type Mark = "a  b";\n',
      "apm/SKILL.md": "a\n",
    },
    change: {
      "ledger/reqs.cue": ledger("後の文"),
      "src/main.ts": main("cannot evaluate: Usage: whyline init | whyline check [--base <ref>]"),
      "src/a.ts": "export function kept(a: number) { return a + 1; }\nexport function grown(a: string, b = 1) { return a + b; }\n",
      "src/b.ts": input("BigIntStats"),
      "src/c.ts": 'export type Mark = "a b";\n',
      "apm/SKILL.md": "a\nb\n",
    },
  });
  rmSync(join(root, marker));
  gitOutput([...author, "commit", "-qam", "fixture"], { cwd: root });
  const run = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "summary-diff.ts"), ...args], { cwd: root, encoding: "utf8", timeout: 60_000 });
  const { status, stdout, stderr } = run("origin/main", "HEAD");
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /- 消したテストのファイル：0 件\n/);
  assert.match(stdout, /- なくなったもの：1 件\n {2}- src\/a\.ts の gone：/);
  assert.match(stdout, /- 変わったもの：4 件\n {2}- コマンド whyline check\n {2}- src\/a\.ts の grown\n {2}- src\/b\.ts の size\n {2}- src\/c\.ts の Mark\n/);
  assert.match(stdout, /^- .*grown\(a: string\): string;\n\+ .*grown\(a: string, b\?: number\): string;$/m);
  assert.match(stdout, /^- .*（Input は node:fs の Stats）\n\+ .*（Input は node:fs の BigIntStats）$/m);
  assert.match(stdout, /apm\/SKILL\.md（\+1 −0 行）/);
  assert.match(stdout, /- 実装待ちの印が外れた要件と仕様：1 件\n {2}- REQ-0001：後の文\n/);
  assert.match(stdout, /REQ-0001 の statement\n\n```diff\n- 前の文\n\+ 後の文\n```/);
  assert.doesNotMatch(stdout, /kept|比べられない/);
  const figure = run("origin/main", "HEAD", "--map").stdout;
  assert.deepEqual([...figure.matchAll(/<div class="level([^"]*)"><b>(.*?)<\/b>/g)].map(([, mark, name]) => name + mark),
    ["インターフェース touched", "動き touched", "検査", "要件と決定 touched"]);
  assert.deepEqual([...figure.matchAll(/src\/ の関数と型：\d+ 件/g)].map(([text]) => text), ["src/ の関数と型：1 件", "src/ の関数と型：3 件"]);
  assert.doesNotMatch(figure, /src\/a\.ts/);
  assert.match(figure, /この図にないファイル：1（src\/main\.ts）</);
  assert.match(figure, /変わらない（テストのファイル 0、検査の設定とコード 0）/);
  assert.match(figure, /実装待ちの印が外れたもの：1 件<\/b><small><span>REQ-0001<\/span>/);
  writeFileSync(join(root, "src/main.ts"), main("使い方を出さない"));
  gitOutput([...author, "commit", "-qam", "fixture"], { cwd: root });
  const unreadable = run("HEAD", "HEAD");
  assert.equal(unreadable.status, 1, unreadable.stdout);
  assert.match(unreadable.stdout, /## インターフェース\n\n\*\*比べられない\*\*：whyline の使い方を読めません/);
  assert.match(unreadable.stdout, /## 変わった要件と決定\n\n- 実装待ちの印が外れた要件と仕様：0 件/);
  const broken = run("HEAD", "HEAD", "--map");
  assert.equal(broken.status, 1, broken.stdout);
  assert.match(broken.stdout, /インターフェース<\/b><small>使う人が触れる所<\/small><div><b class="red">比べられない<\/b>：whyline の使い方を読めません/);
});
