import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

const tester = join(import.meta.dirname, "check-instructions.ts");
const before = "- push の前に `mise run check` を通す。通らない変更は push しない。";
const after = "- CI で変更が検査を通ることは `check` が守らせる。";
const id = "RULE-a7k2";
const check = { kind: "check", name: "check" };
const view = { kind: "viewpoint", path: "reviews/example.md" };
const prose = { kind: "prose" };
const checkRow = { id, enforcer: check, category: "安全", broken: [] };
const viewRow = { id: "RULE-b318", enforcer: view, category: "進め方", broken: [] };
const proseRow = { id: "RULE-c627", enforcer: prose, category: "書き方", why_prose: "機械では決められない", broken: [] };
const todoRow = { ...proseRow, why_prose: "検査をまだ書いていない", next: "手作業の一部を検査へ移す。" };
const defaultRules = [checkRow, viewRow, proseRow];
const mark = (line: string, rule = id) => line + " <!-- " + rule + " -->";
const rootGuide = (rule: string) => [
  "# Guide", "", "## 必ず守ること", "", rule, "", "## 進め方", "",
  "どの単位も Issue の終わりの条件に加えて次を満たせば終わり。", "",
  "- 手作業を確かめる。 <!-- RULE-c627 -->", "",
  "## 別の節", "", "- まだ対象外の箇条。",
].join("\n");

type Fixture = {
  rule?: string;
  ledger?: string;
  rows?: unknown[];
  task?: string;
  job?: string;
  reviewFile?: boolean;
  baseRows?: unknown[];
  eventBaseRows?: unknown[];
  workflowGuide?: string;
  artifacts?: string;
};

function fixture(opts: Fixture = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "whyline-instructions-")));
  function write(path: string, contents: string): void {
    writeFileSync(join(root, path), contents);
  }
  try {
    for (const folder of ["dev", "ledger", "config", "reviews", ".github/workflows"]) mkdirSync(join(root, folder), { recursive: true });
    copyFileSync(tester, join(root, "dev/check-instructions.ts"));
    const task = opts.task ?? "check";
    const job = opts.job ?? "unrelated";
    write("AGENTS.md", rootGuide(opts.rule ?? mark(after)) +
      (opts.artifacts ? "\n\n## Issue と PR の Artifacts\n\n" + opts.artifacts : ""));
    if (opts.workflowGuide !== undefined) write(".github/workflows/AGENTS.md", opts.workflowGuide);
    write("ledger/AGENTS.md", opts.ledger ?? "# REQ\n\n- 観点を読む。 <!-- RULE-b318 -->\n");
    write("package.json", '{"type":"module"}');
    write("mise.toml", '[tasks."' + task + '"]\nrun = "echo unused"\n');
    write(".github/workflows/check.yml", "jobs:\n  fixture:\n    name: " + job + "\n");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
    const writeRules = (rows: unknown[]) => write("config/instruction-rules.json", "[\n" + rows.map((row) => JSON.stringify(row)).join(",\n") + "\n]\n");
    function base(rows: unknown[] | undefined): string {
      if (rows) {
        writeRules(rows);
        git("add", "config/instruction-rules.json");
      }
      git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "base", "--allow-empty");
      return git("rev-parse", "HEAD");
    }
    git("init", "-q", "-b", "main");
    const eventBase = opts.eventBaseRows ? base(opts.eventBaseRows) : undefined;
    base(opts.baseRows);
    if (eventBase) write("event.json", JSON.stringify({ pull_request: { base: { sha: eventBase } } }));
    writeRules(opts.rows ?? defaultRules);
    if (opts.reviewFile !== false) write(view.path, "レビューの観点\n");
    const trusted = [process.env.MISE_TRUSTED_CONFIG_PATHS, join(root, "mise.toml")].filter(Boolean).join(delimiter);
    const result = spawnSync(process.execPath, [join(root, "dev/check-instructions.ts")], {
      cwd: root, encoding: "utf8", timeout: 30_000,
      env: {
        ...process.env, MISE_TRUSTED_CONFIG_PATHS: trusted,
        GITHUB_EVENT_NAME: eventBase ? "pull_request" : "test",
        GITHUB_EVENT_PATH: join(root, "event.json"),
      },
    });
    assert.ifError(result.error);
    return result;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("main に残っていた push 前の指示は ID を付けても通らず、一行の案内に直すと通る", () => {
  const old = fixture({ rule: mark(before) });
  assert.equal(old.status, 1);
  assert.match(old.stderr, /AGENTS\.md:5: RULE-a7k2:.*`check`.*1行の案内/);
  const fixed = fixture();
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.match(fixed.stdout, /3 件、違反 0 件/);
});

const failures: Array<{ name: string; opts: Fixture; diagnostic: RegExp }> = [
  { name: "印のない箇条", opts: { rule: before }, diagnostic: /AGENTS\.md:5: RULE-未指定:.*<!-- RULE-xxxx -->/ },
  { name: "一覧にない ID", opts: { rule: mark(after, "RULE-zz99") }, diagnostic: /AGENTS\.md:5: RULE-zz99:.*登録/ },
  { name: "指示ファイルにない ID", opts: { rows: [...defaultRules, { ...proseRow, id: "RULE-zz99" }] }, diagnostic: /config\/instruction-rules\.json:5: RULE-zz99:.*一覧から ID を除/ },
  { name: "指示ファイルをまたぐ重複 ID", opts: { ledger: "- 観点を読む。 <!-- RULE-b318 -->\n" + mark(after) + "\n" }, diagnostic: /ledger\/AGENTS\.md:2: RULE-a7k2: AGENTS\.md:5 と重複/ },
  { name: "一覧の重複 ID", opts: { rows: [...defaultRules, { ...proseRow, id }] }, diagnostic: /config\/instruction-rules\.json:5: RULE-a7k2:.*1件だけ/ },
  { name: "検査名が違う案内", opts: { rule: mark("- CI の必須検査は `other` が守らせる。") }, diagnostic: /AGENTS\.md:5: RULE-a7k2:.*`check`.*1行/ },
  { name: "案内に続く段落", opts: { rule: mark(after) + "\n\n  テストを通すまで push しない。" }, diagnostic: /AGENTS\.md:5: RULE-a7k2:.*続きの行/ },
  { name: "タスクにも job にもない名前", opts: { task: "other" }, diagnostic: /AGENTS\.md:5: RULE-a7k2:.*タスク名か workflow の job 名/ },
  { name: "実在しないレビューの観点", opts: { reviewFile: false }, diagnostic: /ledger\/AGENTS\.md:3: RULE-b318:.*reviews\/example\.md がありません/ },
];
for (const { name, opts, diagnostic } of failures) {
  test(`${name}を拒否する`, () => {
    const result = fixture(opts);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, diagnostic);
  });
}
test("mise.toml にタスクがなくても実在する workflow の job 名を使える", () => {
  const result = fixture({ task: "other", job: "check" });
  assert.equal(result.status, 0, result.stderr);
});


test("理由ごとの項目と、実際の不備への参照を受け入れる", () => {
  const result = fixture({ rows: [
    { ...checkRow, broken: [19, 20] },
    viewRow,
    { ...todoRow, broken: [21] },
  ], baseRows: [todoRow] });
  assert.equal(result.status, 0, result.stderr);
  const external = fixture({ rows: [checkRow, viewRow, { ...proseRow, why_prose: "リポジトリの外で守っている" }] });
  assert.equal(external.status, 0, external.stderr);
});

const whyProseDiagnostic = /why_prose.*機械では決められない・検査をまだ書いていない・リポジトリの外で守っている.*いずれか.*「リポジトリの外で守っている」.*GitHub の ruleset.*リポジトリの外で違反を実際に止める仕組みがある規則だけ/;
const metadataFailures = [
  { name: "分類なし", rows: [{ ...checkRow, category: undefined }, viewRow, proseRow], diagnostic: /category.*安全・正本・道具・進め方・書き方/ },
  { name: "未知の分類", rows: [{ ...checkRow, category: "品質" }, viewRow, proseRow], diagnostic: /category.*いずれか/ },
  { name: "prose の理由なし", rows: [checkRow, viewRow, { ...proseRow, why_prose: undefined }], diagnostic: whyProseDiagnostic },
  { name: "未知の prose の理由", rows: [checkRow, viewRow, { ...proseRow, why_prose: "その他" }], diagnostic: whyProseDiagnostic },
  { name: "検査に prose の理由", rows: [{ ...checkRow, why_prose: "機械では決められない" }, viewRow, proseRow], diagnostic: /why_prose.*prose の規則だけ/ },
  { name: "「検査をまだ書いていない」で道筋なし", rows: [checkRow, viewRow, { ...todoRow, next: undefined }], diagnostic: /next.*空欄でない1行/ },
  { name: "「検査をまだ書いていない」で空白だけの道筋", rows: [checkRow, viewRow, { ...todoRow, next: "  " }], diagnostic: /next.*空欄でない1行/ },
  { name: "「検査をまだ書いていない」で複数行の道筋", rows: [checkRow, viewRow, { ...todoRow, next: "まず\n次に" }], diagnostic: /next.*空欄でない1行/ },
  { name: "「検査をまだ書いていない」以外の規則に道筋", rows: [checkRow, viewRow, { ...proseRow, next: "次へ" }], diagnostic: /next.*検査をまだ書いていない.*だけ/ },
  { name: "broken なし", rows: [{ ...checkRow, broken: undefined }, viewRow, proseRow], diagnostic: /broken.*不明なら \[\]/ },
  { name: "broken に文字列の番号", rows: [checkRow, viewRow, { ...proseRow, broken: ["#20"] }], diagnostic: /broken.*正の整数/ },
  { name: "broken に正の整数でない番号", rows: [checkRow, viewRow, { ...proseRow, broken: [0, 1.5] }], diagnostic: /broken.*正の整数/ },
];
for (const { name, rows, diagnostic } of metadataFailures) {
  test(`${name}の一覧を拒否する`, () => {
    const result = fixture({ rows });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, diagnostic);
  });
}


test("基点に規則一覧がない初回は件数を比較しない", () => {
  const initial = fixture({ rows: [checkRow, viewRow, todoRow] });
  assert.equal(initial.status, 0, initial.stderr);
  assert.match(initial.stdout, /3 件、違反 0 件/);

  const invalid = fixture({ rows: [checkRow, viewRow, { ...todoRow, next: undefined }] });
  assert.equal(invalid.status, 1, invalid.stderr);
  assert.match(invalid.stderr, /next.*空欄でない1行/);
});

test("基点の件数より増えると新しいIDを指して失敗する", () => {
  const previous = { ...todoRow, id: "RULE-r555" };
  const result = fixture({
    baseRows: [previous],
    rows: [checkRow, viewRow, previous, todoRow],
    ledger: "- 観点を読む。 <!-- RULE-b318 -->\n- 以前から文章で守る。 <!-- RULE-r555 -->\n",
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /: RULE-c627:.*基点の 1 件から 2 件/);
  assert.doesNotMatch(result.stderr, /RULE-r555/);

  // In CI the event's base can differ from the current local main.
  const ci = fixture({ eventBaseRows: [checkRow], baseRows: [todoRow], rows: [checkRow, viewRow, todoRow] });
  assert.equal(ci.status, 1, ci.stderr);
  assert.match(ci.stderr, /RULE-c627:.*基点の 0 件から 1 件/);
});

test("基点と同数なら ID が入れ替わっても通り、減った場合も通る", () => {
  const previous = { ...todoRow, id: "RULE-r555" };
  const same = fixture({ baseRows: [previous], rows: [checkRow, viewRow, todoRow] });
  const fewer = fixture({ baseRows: [previous, todoRow], rows: [checkRow, viewRow, todoRow] });
  assert.equal(same.status, 0, same.stderr);
  assert.equal(fewer.status, 0, fewer.stderr);
});

const artifactsRule = { ...checkRow, id: "RULE-g6t8" };
const workflowRule = { ...proseRow, id: "RULE-z9j4" };
const workflowTable = (row: string) => "| 決まり | 理由 | 守らせる所 |\n| --- | --- | --- |\n" + row;
const workflowRow = "| " + mark("資料は手元で確かめる。", workflowRule.id) + " | CI を増やさない | 人のレビュー |";

test("workflow の表は印と一覧を照合し、片方だけの場合を拒む", () => {
  const unlisted = fixture({ workflowGuide: workflowTable(workflowRow) });
  assert.equal(unlisted.status, 1);
  assert.match(unlisted.stderr, /workflows\/AGENTS\.md:3: RULE-z9j4:.*登録/);
  const missing = fixture({ rows: [...defaultRules, workflowRule], workflowGuide: workflowTable("| 資料を確かめる | 省略 | レビュー |") });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /RULE-z9j4: 指示ファイルに ID の付いた行を/);
});

test("同じ workflow の印を重複して置くと落ちる", () => {
  const result = fixture({ rows: [...defaultRules, workflowRule], workflowGuide: workflowTable(workflowRow + "\n" + workflowRow) });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /workflows\/AGENTS\.md:4: RULE-z9j4:.*重複/);
});

test("Artifacts の節は印付きの規則だけ登録し、中身を説明する箇条は対象にしない", () => {
  const unmarked = "- verification に実際の出力を載せる。";
  const matching = fixture({
    rows: [...defaultRules, artifactsRule, workflowRule],
    workflowGuide: workflowTable(workflowRow),
    artifacts: mark("- Artifacts の判定は `check` が守らせる。", artifactsRule.id) + "\n" + unmarked,
  });
  assert.equal(matching.status, 0, matching.stderr);
  assert.match(matching.stdout, /5 件、違反 0 件/);
});

test("workflow の冒頭の基準も、印を付けた箇条は規則の一覧と照合する", () => {
  const result = fixture({
    rows: [...defaultRules, workflowRule],
    workflowGuide: "# CI に置く検査\n\n" + mark("- CI で止めなければ何が起きるか。", workflowRule.id),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /4 件、違反 0 件/);
});
