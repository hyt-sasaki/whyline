import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { matchesPrefix, prefixesOf, readTable } from "../../../src/kernel/paths.ts";
import { readWordRules } from "../../modules/issue-pr/public.ts";
import { bodyIds, definedIds, headingProblems, pullMessages, timeWarning, wordMatches } from "./body-check.ts";
import { createRepo } from "./output-diff.ts";

test("日本語の隣にある ID も拾い、一部だけ合う文字列と重複は拾わない", async () => {
  const ids = await bodyIds("（SPEC-t6kc）とSPEC-t6kcの件。**DEC-y6f8**、[GROUP-0001](https://example.org)\n" +
    "GOAL-9bj3 VIEW-0001 REQ-12345 xREQ-1234 REQ-abcd_ REQ-abci REQ-abcl REQ-abco REQ-abcu REQ-ABCD BAD-1234");
  assert.deepEqual([...ids], ["SPEC-t6kc", "DEC-y6f8", "GROUP-0001", "GOAL-9bj3", "VIEW-0001"]);
});

test("コードの中の ID は、箇条書きや引用の中でも、バッククォートが重なっていても拾わない", async () => {
  const ids = await bodyIds([
    "- `REQ-0001`・``REQ-0002 `例` `` と REQ-0003",
    "", "> ~~~cue", "> REQ-0004", "> ~~~", "",
    "    REQ-0005", "", "````md", "```", "REQ-0006", "```", "````",
    "REQ-0007 と ``REQ-0008", "REQ-0009``", "", "```", "REQ-0010",
  ].join("\r\n"));
  assert.deepEqual([...ids], ["REQ-0003", "REQ-0007"]);
  assert.deepEqual([...await bodyIds("閉じていない `REQ-0011")], ["REQ-0011"]);
});

const words = ".yomiyasu-words/flag.txt";
const patterns = ".yomiyasu-words/flag-patterns.txt";
const template = ".github/pull_request_template.md";

test("2 つの言葉の一覧の言葉を書くと、どの言葉も、本文の行番号と言い換えを付けて見つける", async () => {
  const { rules, warnings } = readWordRules();
  assert.deepEqual(warnings, []);
  const rows = (file: string) => readFileSync(file, "utf8").split(/\r?\n/)
    .filter(line => line && !line.startsWith("#")).map(line => line.split("\t"));
  const examples = ["入口", "相手", "前置き", "写しを", "実物", "見本", "置き場", "その版を", "アイデアの種", "決まり",
    "製品の規則", "落ちる組", "読み解けない", "欄の名前", "上の表", "規則を足す"];
  const literals = rows(words);
  const expressions = rows(patterns);
  assert.equal(literals.length, 23);
  assert.equal(expressions.length, examples.length);
  for (const [word, advice] of literals) {
    const hits = await wordMatches(`\n${word}\n`, rules);
    assert.ok(hits.some(hit => hit.line === 2 && hit.word === word && hit.advice === advice && hit.literal), word);
  }
  for (const [i, [advice]] of expressions.entries()) {
    const hits = await wordMatches(examples[i], rules);
    assert.ok(hits.some(hit => hit.line === 1 && hit.advice === advice && !hit.literal), advice);
  }
});

test("言葉の一覧のタブが 1 つ消えると、その行の番号を示して警告する", t => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-words-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const lists = ["flag.txt", "flag-patterns.txt"];
  for (const name of lists) writeFileSync(join(dir, name), readFileSync(join(".yomiyasu-words", name)));
  const original = readWordRules(dir);
  assert.deepEqual(original.warnings, []);
  for (const name of lists) {
    const file = join(dir, name);
    const lines = readFileSync(file, "utf8").split("\n");
    for (const [index, line] of lines.entries()) {
      if (!line.includes("\t")) continue;
      writeFileSync(file, lines.with(index, line.replace("\t", " ")).join("\n"));
      const { rules, warnings } = readWordRules(dir);
      assert.equal(rules.length, original.rules.length - 1);
      assert.equal(warnings.length, 1);
      assert.ok(warnings[0].startsWith(`${file}:${index + 1}:`), warnings[0]);
      assert.match(warnings[0], /タブ/);
    }
    writeFileSync(file, lines.join("\n"));
  }
});

test("改行が CRLF でも、最後の行に改行がなくても、言葉の前後を行全体で見て、別の言葉の一部は拾わない", async () => {
  const { rules } = readWordRules();
  const text = ["受け入れテストが決まりました。出入口、取り決め、最初の段落。", "相手側、置き場所、書き写し、出版の予定。",
    "確かめる。決まり**ました**。決まり`値`。", "決まり", "決まり：決まり2 決まり「引用」", "決まり"].join("\r\n");
  const hits = await wordMatches(text, rules);
  assert.deepEqual(hits.map(hit => [hit.line, hit.word]), [[4, "決まり"], [5, "決まり"], [5, "決まり"], [5, "決まり"], [6, "決まり"]]);
});

test("コード、URL、かぎ括弧の中の言葉は拾わず、ほかの言葉は正しい行番号で見つける", async () => {
  const { rules } = readWordRules();
  const text = [
    "「読む範囲」という言葉をやめる。「**入口**と「実物」", "見本」 `道具` 道具", "",
    "> ~~~md", "> 読む範囲", "> ~~~", "", "    読む範囲", "",
    "- ``道具 `実物` 入口``、`読む範囲", "道具` と **読む範囲**", "",
    "https://example.org/道具 <https://example.org/見本> [入口](https://example.org/読む範囲)",
    "https://example.org/道具。実物", "`「` 道具 `」`", "「閉じていない 見本",
    "（https://example.org/道具）で入口を確認", "<code>入口</code> と <pre>**実物**</pre>、写しを確認",
    "(https://example.org/a_(b)/道具)見本", "道具\0" + "0\0",
    "```", "入口",
  ].join("\r\n");
  const hits = await wordMatches(text, rules);
  assert.deepEqual(hits.map(hit => [hit.line, hit.word]), [
    [2, "道具"], [11, "読む範囲"], [13, "入口"], [14, "実物"], [15, "道具"], [16, "見本"],
    [17, "入口"], [18, "写し"], [19, "見本"], [20, "道具"],
  ]);
});

test("相対パスや括弧の重なった URL の中の言葉は拾わず、リンクの文字と URL のあとの言葉は見つける", async () => {
  const { rules } = readWordRules();
  const text = [
    "[説明](../読む範囲.md) [入口](./docs/道具#見本)",
    '![見本](/docs/入口.png "実物") と [説明](#道具)',
    "<https://example.org/入口、見本> と 道具",
    "(https://example.org/a_(b(c))/入口)見本",
    "実物\uE0000\uE000 &#xE000;42&#xE000;",
    "[見本][入口] と [道具][入口]",
    "((https://example.org/道具)https://example.org/見本)入口",
    "", "[入口]: ../読む範囲.md",
  ].join("\n");
  const hits = await wordMatches(text, rules);
  assert.deepEqual(hits.map(hit => [hit.line, hit.word]), [
    [1, "入口"], [2, "見本"], [3, "道具"], [4, "見本"], [5, "実物"],
    [6, "見本"], [6, "道具"], [7, "入口"],
  ]);
});

const ledger = { entries: [
  { name: "new.cue", mode: 0o100644, object: { isTruncated: false, text:
    'nodes: "SPEC-t6kc": {goal: "GOAL-1234"}\n// nodes: "REQ-2q76": {}\npending: "REQ-1111": true' } },
  { name: "note.md", mode: 0o100644, object: { isTruncated: false, text: 'nodes: "REQ-2222": {}' } },
] };
const views = { entries: [
  { name: "VIEW-8q3d.coupling.md", mode: 0o100644 }, { name: "VIEW-0001.link.md", mode: 0o120000 },
  { name: "VIEW-0002.md", mode: 0o100644 }, { name: "VIEW-0003.demo.md", mode: 0o040000 },
] };

test("定義された ID はノードの定義と観点のファイル名からだけ数え、途中で切れたデータなら止まる", () => {
  assert.deepEqual([...definedIds({ ledger, views })], ["SPEC-t6kc", "VIEW-8q3d"]);
  const truncated = structuredClone(ledger);
  truncated.entries[0].object.isTruncated = true;
  assert.throws(() => definedIds({ ledger: truncated, views: null }), /全文/);
  assert.throws(() => definedIds({ ledger: { entries: [] }, views: null }), /定義/);
});

function checker(t: TestContext, files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-body-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "repo");
  // Only origin/main has this CLI. The test commits carry route responses in their subjects.
  createRepo(cwd, { base: {
    [template]: "## 消せる節\n<!-- なければこの節を消す。 -->\n",
    ...files,
    [words]: readFileSync(words, "utf8"),
    [patterns]: readFileSync(patterns, "utf8"),
    "ledger/schema.cue": readFileSync("ledger/schema.cue", "utf8"),
    "package.json": '{"type":"module"}',
    "src/main.ts": `import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
assert.deepEqual(process.argv.slice(2), ["route", "--base", git("rev-parse", "HEAD^")]);
console.log(git("show", "-s", "--format=%s", "HEAD"));`,
  }, change: { "src/main.ts": 'throw new Error("PR code must not run");' } });
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=fixture", "-c",
    "user.email=fixture@example.invalid", ...args], { cwd, encoding: "utf8" }).trim();
  const baseRefOid = git("rev-parse", "HEAD");
  const pull = (kinds: unknown, body: string, tree = "HEAD^{tree}") => ({
    __typename: "PullRequest", body, baseRefOid,
    headRefOid: git("commit-tree", tree, "-p", baseRefOid, "-m", JSON.stringify({ kinds })),
  });
  const log = join(dir, "calls");
  writeFileSync(join(dir, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const { query, variables } = JSON.parse(fs.readFileSync(0, "utf8"));
if (!query.startsWith("query(")) process.exit(1);
if (query.includes("issueOrPullRequest") && !["Issue", "PullRequest"].every(type =>
  new RegExp("on " + type + " *[{][^}]*title").test(query))) process.exit(1);
if (query.includes("issueOrPullRequest") &&
  (query.includes("mergedAt") || !["baseRefOid", "headRefOid"].every(field => query.includes(field)))) process.exit(1);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(variables) + "\\n");
const responses = JSON.parse(process.env.RESPONSES);
const repository = query.includes("issueOrPullRequest") ? responses.item : responses.files;
console.log(JSON.stringify({ data: { repository } }));`, { mode: 0o755 });
  const run = (args: string[], item: object | null) => {
    writeFileSync(log, "");
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "body-check.ts"), ...args], { cwd, encoding: "utf8",
      env: { ...process.env, PATH: [dir, dirname(process.execPath), process.env.PATH].join(delimiter),
        RESPONSES: JSON.stringify({ item: { issueOrPullRequest: item && { title: "", ...item } }, files: { ledger, views } }) },
    });
    assert.equal(result.status, 0, result.stderr);
    const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as unknown);
    return { calls, output: result.stdout, warning: result.stderr };
  };
  return { run, pull, cwd, git };
}

const reason489 = "テストは #436 で決めたもので、この PR では変えていない。";
const reason538 = "追加したテスト4件の合計 CPU 時間は2.92秒でした。Git の応答が欠けても検査に通ってしまう不具合などを防ぐため、4件とも残します。";
const jan9 = new Date("2027-01-09T23:59:59.999+09:00");
const jan10 = new Date("2027-01-10T00:00:00+09:00");
const measured = "検査の時間：+5.1 CPU 秒（SPEC-7dhv +5.1）。同じ分の短縮：";

test("#489 と #538 の理由だけでは、時間の行と、2 CPU 秒以上増えたときの短縮の代わりにならない", async () => {
  for (const reason of [reason489, reason538]) {
    assert.match(await timeWarning(`| **健康状態** | ${reason} |`, jan9) ?? "", /検査の時間：/);
    const line = reason === reason489 ? measured : "検査の時間：+2.92 CPU 秒。同じ分の短縮：";
    assert.match(await timeWarning(line + reason, jan9) ?? "", /警告.*同じ分の短縮：.*#番号（使う分）.*管理者の返事へのリンク/);
  }
  const body = "<details>\r\n<summary>レビュー</summary>\r\n\r\n## 検査の時間\r\n\r\n";
  assert.equal(await timeWarning(body + measured + "#9999（5.1）\r\n\r\n</details>", jan10), undefined);
  for (const example of ["<!-- " + measured + "#9999（5.1） -->", "~~~\n" + measured + "#9999（5.1）\n~~~",
    "> " + measured + "#9999（5.1）", "検査の時間：見積もり + CPU 秒（SPEC-7dhv 起動 回）。同じ分の短縮："]) {
    assert.match(await timeWarning(example, jan9) ?? "", /mise run tests:time/);
  }
});

test("実測も見積もりも +2 CPU 秒から、同じ行の短縮か管理者の返事を確かめる", async () => {
  const estimate = "検査の時間：見積もり +2 CPU 秒（SPEC-7dhv 起動 5 回）。同じ分の短縮：";
  for (const total of ["-5.1", "0.0", "+1.999", "見積もり +1.6"]) {
    assert.equal(await timeWarning(`検査の時間：${total} CPU 秒。`, jan9), undefined);
  }
  for (const line of ["検査の時間：+2.0 CPU 秒。", estimate]) {
    assert.match(await timeWarning(line, jan9) ?? "", /2 CPU 秒以上.*同じ分の短縮：/);
  }
  const link = "https://github.com/hyt-sasaki/whyline/pull/489";
  for (const text of ["#9999", "#9999（理由）", "#9999（0）", link, "<!-- #9999（5.1） -->", "\n#9999（5.1）"]) {
    assert.match(await timeWarning(measured + text, jan9) ?? "", /同じ分の短縮：/);
  }
  const hidden = "検査の時間：+5.1 CPU 秒。<!-- 同じ分の短縮：#9999（5.1） -->";
  assert.match(await timeWarning(hidden, jan9) ?? "", /同じ分の短縮：/);
  for (const text of ["#9999（2）", link + "#issuecomment-123", link + "#issuecomment-123。",
    `[管理者の返事](${link}#pullrequestreview-123)`]) {
    assert.equal(await timeWarning(estimate + text, jan10), undefined);
  }
});

test("GitHub の検査を足す PR は、変わったテストが 0.0 でも検査の名前を求め、2 CPU 秒以上なら短縮か、先に終わる別のジョブの時間を確かめる", async () => {
  const warn = (line: string, tasks = ["check:dev-tools"]) => timeWarning(line, jan10, tasks);
  for (const line of ["", "検査の時間：0.0 CPU 秒（対象のテストに変更なし）。"]) {
    assert.match(await warn(line) ?? "", /GitHub で動く検査が増えるか変わります（check:dev-tools）.*mise run tests:time/);
  }
  assert.equal(await warn("検査の時間：+0.8 CPU 秒（check:deps +0.8）。", ["check:deps"]), undefined);
  const line = "検査の時間：+171.4 CPU 秒（check:dev-tools +171.4）。";
  assert.match(await warn(line + "同じ分の短縮：") ?? "", /2 CPU 秒以上.*別のジョブの時間：.*check:dev-tools 80・82・79 秒/);
  assert.equal(await warn(line + "同じ分の短縮：#9999（172）"), undefined);
  const jobs = line + "別のジョブの時間：";
  assert.equal(await warn(jobs + "check:dev-tools 80・82・79.5 秒、check:ci 103・110・99 秒"), undefined);
  for (const text of ["check:dev-tools 80・82 秒、check:ci 103・110 秒", "check:dev-tools 80・82・79 秒",
    "check:dev-tools 80・112・79 秒、check:ci 103・110・99 秒", "check:a 80・82・79 秒、check:ci 103・110・99 秒"]) {
    assert.match(await warn(jobs + text) ?? "", /2 CPU 秒以上/, text);
  }
  const withTests = "検査の時間：+8.35 CPU 秒（dev/a.test.ts +7.94、check:dev-tools +0.41）。別のジョブの時間：";
  assert.match(await warn(withTests + "check:dev-tools 1・1・1 秒、check:ci 103・110・99 秒") ?? "", /2 CPU 秒以上/,
    "増えたテストの分は、別のジョブの時間では通さない");
  assert.match(await timeWarning(jobs + "check:dev-tools 80・82・79 秒、check:ci 103・110・99 秒", jan10) ?? "", /2 CPU 秒以上/,
    "テストだけが増えた PR は、別のジョブの時間では通さない");
});

test("#400（記録）の例外は日本時間の 2027-01-09 まで", async () => {
  const exception = measured + "#400（記録）";
  assert.equal(await timeWarning(exception, jan9), undefined);
  assert.match(await timeWarning(measured, jan9) ?? "", /2027-01-09.*#400（記録）/);
  assert.match(await timeWarning(exception, jan10) ?? "", /#番号（使う分）/);
  assert.doesNotMatch(await timeWarning(exception, jan10) ?? "", /#400/);
});

test("#386 の前の本文とタイトルを渡すと、ID がなくても言葉を警告し、存在しない ID の警告も残る", (t) => {
  // #489 のように印だけが消える PR で、時間の行と用語の警告を一度に確かめる。
  const marker = "ledger/pending/SPEC-7dhv.cue";
  const { run, pull, git } = checker(t, {
    [marker]: 'package ledger\npending: "SPEC-7dhv": true\n',
    "acceptance/SPEC-7dhv.unjudged-edit.test.ts": 'throw new Error("PR test must not run");',
  });
  git("update-index", "--force-remove", "--", marker);
  const body = "\n違反を決めるコードを変えるときは、まず検査ごとに実物を使うテストを書きます\n" + reason489;
  const pr = run(["386"], { ...pull(["product"], body, git("write-tree")), title: "読む範囲" });
  assert.deepEqual(pr.calls, [{ number: 386 }]);
  assert.equal(pr.output, "変更の種類: 製品\n");
  assert.match(pr.warning, /タイトル.*1 行目.*読む範囲.*レビュー範囲/);
  assert.match(pr.warning, /本文.*2 行目.*違反を決めるコード.*検査の判定ロジック/);
  assert.match(pr.warning, /本文.*2 行目.*実物（実際のファイル）/);
  assert.match(pr.warning, /警告.*mise run tests:time.*検査の時間：.*1 行/);
  const issue = run(["42"], { __typename: "Issue", title: "入口", body: "道具と「REQ-2q76」" });
  assert.match(issue.warning, /タイトル.*1 行目.*入口（開始条件、公開 API・コマンド）/);
  assert.match(issue.warning, /本文.*1 行目.*道具.*ツール、スクリプト/);
  assert.match(issue.warning, /警告.*REQ-2q76.*定義/);
});

test("言葉の一覧に誤った行があると、その行を説明し、ほかの行の言葉と存在しない ID も警告する", (t) => {
  const { run, cwd } = checker(t);
  writeFileSync(join(cwd, words), "# comment\r\n\r\n道具 ツール\r\na.b\t置換\r\n");
  writeFileSync(join(cwd, patterns), "見本 → 例\n例外\t[\n入口（開始条件）\t(?<!出)入口\n");
  const { warning } = run(["1"], { __typename: "Issue", title: "axb", body: "a.b 入口 REQ-2q76" });
  assert.match(warning, /flag\.txt:3.*タブ/);
  assert.match(warning, /flag-patterns\.txt:1.*タブ/);
  assert.match(warning, /flag-patterns\.txt:2.*正規表現/);
  assert.match(warning, /本文.*a\.b.*置換/);
  assert.doesNotMatch(warning, /タイトル/);
  assert.match(warning, /入口（開始条件）/);
  assert.match(warning, /警告.*REQ-2q76.*定義/);
});

test("PR ならその head、Issue なら main の定義を読み、読めないときも警告だけで終わる", (t) => {
  const { run, pull: request } = checker(t);
  const paths = (ref: string) => ({ ledger: ref + ":ledger", views: ref + ":.apm/skills/design-viewpoints/viewpoints" });
  const item = request(["product"], "（SPEC-t6kc） VIEW-0001 VIEW-0001 `VIEW-0002` VIEW-8q3d");
  const pull = run(["141"], item);
  assert.deepEqual(pull.calls, [{ number: 141 }, paths(item.headRefOid)]);
  assert.equal(pull.output, "変更の種類: 製品\n");
  assert.match(pull.warning, /警告.*VIEW-0001.*打ち間違い.*バッククォート/);
  assert.equal(pull.warning.trim().split("\n").length, 1);
  const issue = run(["42"], { __typename: "Issue", body: "REQ-2q76" });
  assert.equal(issue.output, "");
  assert.deepEqual(issue.calls, [{ number: 42 }, paths("refs/heads/main")]);
  assert.match(issue.warning, /警告.*REQ-2q76/);
  assert.deepEqual(run(["5"], { __typename: "Issue", body: "`REQ-0000`" }), { calls: [{ number: 5 }], output: "", warning: "" });
  assert.deepEqual(run(["--help"], null).calls, []);
  assert.match(run(["123"], null).warning, /確認できません/);
  const invalid = run(["141"], { __typename: "PullRequest", headRefOid: "main", body: "REQ-0001" });
  assert.deepEqual(invalid.calls, [{ number: 141 }]);
  assert.match(invalid.warning, /確認できません/);
});

test("config/instruction-rules.cue だけを変えた PR でも、本機能への取り込みを決めるように警告する", async () => {
  const { kinds } = readTable(["ledger/schema.cue", "ledger/paths.cue"]);
  const kind = prefixesOf(kinds).find(([prefix]) => matchesPrefix("config/instruction-rules.cue", prefix))?.[1] ?? "development";
  assert.equal(kind, "development");
  assert.match((await pullMessages("", [kind])).warning ?? "", /本機能への取り込み/);
});

test("テンプレートの見出しをすべて書いても、消してよい節をすべて消しても警告せず、残りのどの 1 つを消しても、その見出しを足すように知らせる", async () => {
  const text = readFileSync(template, "utf8");
  assert.deepEqual(await headingProblems(text.replaceAll("\n", "\r\n"), text), []);
  const sections = text.split(/^(?=## )/m).slice(1);
  const required = sections.filter(section => !/この節を消|ときだけ残す/.test(section));
  assert.ok(required.length > 0 && required.length < sections.length);
  assert.deepEqual(await headingProblems(required.join(""), text), []);
  for (const [i, section] of required.entries()) {
    const problems = await headingProblems(required.toSpliced(i, 1).join(""), text);
    assert.equal(problems.length, 1);
    assert.ok(problems[0].startsWith(`「${section.split("\n", 1)[0]}」がありません`), problems[0]);
  }
});

test("テンプレートにない見出し、2 回ある見出し、違う順の見出しだけを、直し方を付けて知らせ、コードとコメントの中の見出しは数えない", async () => {
  const text = "## A\n\n## B\n<!-- 「新しい仕組み」のときだけ残す。 -->\n\n## C\n<!-- 必ず書く。 -->\n";
  const cases: [string, RegExp[]][] = [
    ["## A\n\n### 経緯\n\n~~~md\n## 経緯\n~~~\n\n<!--\n## 経緯\n-->\n\n> ## 経緯\n\n## C\n", []],
    ["## A\n\n## 経緯\n\n## C\n", [/「## 経緯」.*テンプレートにない.*近い節に移し.*見てほしい所.*###/]],
    ["## A\n\n## C\n\n## A\n", [/「## A」が 2 回以上.*1 つにまとめ/]],
    ["## C\n\n## B\n\n## A\n", [/順.*「A」、「B」、「C」の順に並べ/]],
    ["~~~md\n## A\n~~~\n\n## C\n", [/「## A」がありません.*足し/]],
  ];
  for (const [body, expected] of cases) {
    const problems = await headingProblems(body, text);
    assert.equal(problems.length, expected.length, problems.join("\n"));
    for (const [i, pattern] of expected.entries()) assert.match(problems[i], pattern);
  }
  await assert.rejects(headingProblems("## A\n", ""), /見出しがありません/);
});

test("PR の見出しは main のテンプレートと比べ、PR がテンプレートを変えていても main に合わせ、Issue の見出しは見ない", t => {
  const { run, pull, git } = checker(t, { [template]: "## いまの見出し\n", "new.md": "## 新しい見出し\n" });
  git("update-index", "--cacheinfo", `100644,${git("rev-parse", "HEAD:new.md")},${template}`);
  const { warning } = run(["7"], pull(["product"], "## 新しい見出し\n", git("write-tree")));
  assert.match(warning, /警告: 「## 新しい見出し」はテンプレートにない/);
  assert.match(warning, /警告: 「## いまの見出し」がありません/);
  assert.equal(run(["42"], { __typename: "Issue", body: "## 新しい見出し\n" }).warning, "");
  git("update-ref", "-d", "refs/remotes/origin/main");
  assert.match(run(["7"], pull(["product"], "")).warning, /本文の見出しを確認できませんでした.*git fetch origin main/);
});

test("変更の種類をすべて表示し、product か spec を含む変更と空の変更には、取り込みの警告を出さない", async () => {
  for (const [kinds, expected] of [
    [["product"], "製品"], [["spec"], "仕様"], [[], "なし"],
    [["product", "spec"], "製品・仕様"],
    [["product", "development"], "製品・開発"], [["spec", "development"], "仕様・開発"],
    [["product", "spec", "development"], "製品・仕様・開発"],
  ] as const) {
    assert.deepEqual(await pullMessages("", kinds), { summary: `変更の種類: ${expected}` });
  }
});

test("開発だけの変更は、決まった節の初めに取り込みの判断を書いていないと警告し、コメントやコードの中の判断は数えない", async () => {
  const check = (body: string) => pullMessages(body, ["development"]);
  const section = "## 本機能への取り込み\r\n<!-- 取り込む：#1 -->\r\n\r\n";
  for (const body of ["", readFileSync(".github/pull_request_template.md", "utf8"), "保留：#2",
    section + "あとで保留します\n取り込む：#1", section + "## 次の節\n保留：#2",
    "~~~md\n" + section + "取り込む：#1\n~~~", section + "> 取り込まない：例", section + "`保留`：#2"]) {
    const result = await check(body);
    assert.equal(result.summary, "変更の種類: 開発");
    assert.match(result.warning ?? "", /警告.*## 本機能への取り込み.*1 行.*取り込む：REQ の案を書いた Issue の番号\n.*取り込まない：理由.*保留：.*取り込み候補.*Issue/s);
  }
  for (const line of ["取り込む：#123", "取り込まない このリポジトリだけで使うため", "保留：#456"]) {
    assert.deepEqual(await check(section + line + "\n## 次の節"), { summary: "変更の種類: 開発" });
  }
});

test("ID のない PR でも変更の種類を表示し、開発だけのときに限って警告する。GitHub で動く検査が増えたら、その名前も知らせる", (t) => {
  const added = '[tasks]\n"check:new" = "node new.ts"\n"check:ci" = { depends = ["check:new"] }\n';
  const { run, pull, git } = checker(t, { "added.toml": added, "mise.toml": added.replace('["check:new"]', "[]"),
    ".github/workflows/check.yml": "jobs: { checks: { steps: [{ run: mise run check:ci }] } }\n" });
  git("update-index", "--cacheinfo", "100644," + git("rev-parse", "HEAD:added.toml") + ",mise.toml");
  const dev = run(["7"], pull(["development"], "検査の時間：0.0 CPU 秒（対象のテストに変更なし）。", git("write-tree")));
  assert.deepEqual(dev.calls, [{ number: 7 }]);
  assert.equal(dev.output, "変更の種類: 開発\n");
  assert.match(dev.warning, /警告.*## 本機能への取り込み/);
  assert.match(dev.warning, /警告.*GitHub で動く検査が増えるか変わります（check:new）/);
  assert.deepEqual(run(["7"], pull(["spec", "development"], "")), {
    calls: [{ number: 7 }], output: "変更の種類: 仕様・開発\n", warning: "",
  });
});

test("変更の種類を確認できないと、開発とは決めつけずに知らせ、存在しない ID の警告も出す", (t) => {
  const { run, pull } = checker(t);
  for (const item of [pull(undefined, "REQ-2q76"), pull(["unknown"], "REQ-2q76"),
    { ...pull(["development"], "REQ-2q76"), baseRefOid: "main" }]) {
    const result = run(["7"], item);
    assert.equal(result.output, "");
    assert.match(result.warning, /変更の種類を確認できません.*git fetch/);
    assert.match(result.warning, /警告.*REQ-2q76/);
    assert.doesNotMatch(result.warning, /本機能への取り込み/);
  }
});
