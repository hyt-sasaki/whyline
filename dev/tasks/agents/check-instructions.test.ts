import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const config = "config/instruction-rules.cue";
// 本物の定義を使い、モデル名と ID ごとのデータだけをテスト用に差し替える。
const schema = readFileSync(join(import.meta.dirname, "../../..", config), "utf8").split("\nmodels:", 1)[0];
const instruction = "- 変更の理由を説明する。";
const id = "RULE-a7k2";
const proseRow = { id: "RULE-c627", category: "書き方", assumes: "project", why_prose: "機械では決められない", broken: [] };
const rootRow = { ...proseRow, id, category: "安全" };
const ledgerRow = { ...proseRow, id: "RULE-b318", category: "進め方" };
const todoRow = { ...proseRow, why_prose: "検査をまだ書いていない", next: "手作業の一部を検査へ移す。" };
const external = { why_prose: "リポジトリの外で守っている", enforced_by: "GitHub の ruleset の必須チェック" };
const localCheck = "CI に置かないと決めた";
const defaultRules = [rootRow, ledgerRow, proseRow];
const mark = (line: string, rule = id) => line + " <!-- " + rule + " -->";
const rootGuide = (rule: string, guidance = "") => [
  "# Guide", "", "## 必ず守ること", "", rule, "", "## 進め方", guidance,
  "どの単位も Issue の終わりの条件に加えて次を満たせば終わり。", "",
  "- 手作業を確かめる。 <!-- RULE-c627 -->", "",
  "## 別の節", "", "- まだ対象外の箇条。",
].join("\n");

type Row = { id: string; [key: string]: unknown };
type Fixture = {
  rule?: string;
  ledger?: string;
  models?: string[] | null;
  rows?: Row[];
  baseRows?: Row[];
  checkBaseRows?: Row[];
  jsonBase?: boolean;
  workflowGuide?: string;
  artifacts?: string;
  skill?: string;
  guidance?: string;
};

function fixture(opts: Fixture = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "whyline-instructions-")));
  function write(path: string, contents: string): void {
    writeFileSync(join(root, path), contents);
  }
  try {
    for (const folder of ["dev/modules/external", "dev/tasks/agents", "ledger", "config", ".github/workflows"]) mkdirSync(join(root, folder), { recursive: true });
    for (const file of ["tasks/agents/check-instructions.ts", "modules/external/check-base.ts", "modules/external/cue.ts", "modules/external/git.ts"]) {
      copyFileSync(join(import.meta.dirname, "../..", file), join(root, "dev", file));
    }
    write("AGENTS.md", rootGuide(opts.rule ?? mark(instruction), opts.guidance) +
      (opts.artifacts ? "\n\n## Issue と PR の Artifacts\n\n" + opts.artifacts : ""));
    if (opts.skill !== undefined) {
      const folder = ".apm/skills/issue-pr-artifacts";
      mkdirSync(join(root, folder), { recursive: true });
      write(folder + "/SKILL.md", opts.skill);
    }
    if (opts.workflowGuide !== undefined) write(".github/workflows/AGENTS.md", opts.workflowGuide);
    write("ledger/AGENTS.md", opts.ledger ?? "# REQ\n\n- 変更を確認する。 <!-- RULE-b318 -->\n");
    write("package.json", '{"type":"module"}');
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
    function writeRules(rows: Row[]): void {
      const data = rows.map(({ id, ...fields }) => `rules: ${JSON.stringify(id)}: ${JSON.stringify(fields)}`);
      const models = opts.models === null ? "" : "models: " + JSON.stringify(opts.models ?? []);
      write(config, [schema, models, ...data, ""].join("\n"));
    }
    function base(rows?: Row[]): string {
      if (rows) {
        if (opts.jsonBase) write("config/instruction-rules.json", JSON.stringify(rows));
        else writeRules(rows);
        git("add", "config");
      }
      git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "base", "--allow-empty");
      return git("rev-parse", "HEAD");
    }
    git("init", "-q", "-b", "main");
    const checkBase = opts.checkBaseRows ? base(opts.checkBaseRows) : undefined;
    base(opts.baseRows);
    writeRules(opts.rows ?? defaultRules);
    const result = spawnSync(process.execPath, [join(root, "dev/tasks/agents/check-instructions.ts")], {
      cwd: root, encoding: "utf8", timeout: 30_000,
      env: { ...process.env, CHECK_BASE: checkBase },
    });
    assert.ifError(result.error);
    return result;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const failures: Array<{ name: string; opts: Fixture; diagnostic: RegExp }> = [
  { name: "印のない箇条", opts: { rule: instruction }, diagnostic: /AGENTS\.md:5: RULE-未指定:.*<!-- RULE-xxxx -->/ },
  { name: "一覧にない ID", opts: { rule: mark(instruction, "RULE-zz99") }, diagnostic: /AGENTS\.md:5: RULE-zz99:.*instruction-rules\.cue.*登録/ },
  { name: "指示ファイルにない ID", opts: { rows: [...defaultRules, { ...proseRow, id: "RULE-zz99" }] }, diagnostic: /config\/instruction-rules\.cue:\d+: RULE-zz99:.*一覧から ID を除/ },
  { name: "指示ファイルをまたぐ重複 ID", opts: { ledger: "- 変更を確認する。 <!-- RULE-b318 -->\n" + mark(instruction) + "\n" }, diagnostic: /ledger\/AGENTS\.md:2: RULE-a7k2: AGENTS\.md:5 と重複/ },
];
for (const { name, opts, diagnostic } of failures) {
  test(`${name}を拒否する`, () => {
    const result = fixture(opts);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, diagnostic);
  });
}

test("外で守る仕組みの名前、検査へ移す道筋、実際の不備への参照を受け入れる", () => {
  const result = fixture({ rows: [
    { ...rootRow, broken: [19, 20] },
    { ...ledgerRow, ...external },
    { ...todoRow, broken: [21] },
  ], baseRows: [todoRow] });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /3 件、違反 0 件/);
});

const localCheckDiagnostic = /「CI に置かないと決めた」.*手元で走らせる検査.*CI に置かない理由.*\.github\/workflows\/AGENTS\.md.*規則だけ/;
const whyProseDiagnostic = new RegExp(
  /why_prose.*機械では決められない・検査をまだ書いていない・リポジトリの外で守っている・CI に置かないと決めた.*いずれか/.source +
  /.*「リポジトリの外で守っている」.*GitHub の ruleset.*リポジトリの外で違反を実際に止める仕組みがある規則だけ.*/.source +
  localCheckDiagnostic.source,
);
const nextDiagnostic = /next.*空欄でない1行/;
const enforcedByDiagnostic = /リポジトリの外で守っている.*enforced_by.*違反を止める仕組みの名前.*空欄でない1行/;
const removeEnforcedBy = /リポジトリの外で守っている.*以外.*enforced_by.*削除/;
const assumesDiagnostic = /assumes.*リポジトリの決まりなら project.*モデルの弱さを補う規則なら model にしてください/;
const testedOnDiagnostic = /model.*tested_on.*モデル名.*リスト.*\[\]/;
const versionDiagnostic = /版の付いたモデル名（例：claude-opus-5-6）を書いてください/;

test("models の抜けや版のない名前をファイル名と直し方を示して拒否する", () => {
  for (const models of [null, ["alpha-1", "Opus"], ["alpha-1\nbeta-2"]]) {
    const result = fixture({ models });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /config\/instruction-rules\.cue/);
    assert.match(result.stderr, /models/);
    assert.match(result.stderr, versionDiagnostic);
  }
});

const metadataFailures = [
  { name: "assumes なし", row: { ...proseRow, assumes: undefined }, diagnostic: assumesDiagnostic },
  { name: "未知の assumes", row: { ...proseRow, assumes: "other" }, diagnostic: assumesDiagnostic },
  { name: "model で tested_on なし", row: { ...proseRow, assumes: "model" }, diagnostic: testedOnDiagnostic },
  { name: "project に tested_on", row: { ...proseRow, tested_on: [] }, diagnostic: /project.*tested_on.*削除/ },
  { name: "tested_on に数値", row: { ...proseRow, assumes: "model", tested_on: [42] }, diagnostic: testedOnDiagnostic },
  { name: "tested_on に版のない名前", row: { ...proseRow, assumes: "model", tested_on: ["alpha-1", "Sonnet"] }, diagnostic: versionDiagnostic },
  { name: "分類なし", row: { ...proseRow, category: undefined }, diagnostic: /category.*安全・正本・道具・進め方・書き方/ },
  { name: "未知の分類", row: { ...proseRow, category: "品質" }, diagnostic: /category.*いずれか/ },
  { name: "理由なし", row: { ...proseRow, why_prose: undefined }, diagnostic: whyProseDiagnostic },
  { name: "未知の理由", row: { ...proseRow, why_prose: "その他" }, diagnostic: whyProseDiagnostic },
  { name: "道筋なし", row: { ...todoRow, next: undefined }, diagnostic: nextDiagnostic },
  { name: "空の道筋", row: { ...todoRow, next: "" }, diagnostic: nextDiagnostic },
  { name: "文字列でない道筋", row: { ...todoRow, next: 42 }, diagnostic: nextDiagnostic },
  { name: "空白だけの道筋", row: { ...todoRow, next: "　 \t" }, diagnostic: nextDiagnostic },
  { name: "複数行の道筋", row: { ...todoRow, next: "まず\n次に" }, diagnostic: nextDiagnostic },
  { name: "行区切りを含む道筋", row: { ...todoRow, next: "まず\u2028次に" }, diagnostic: nextDiagnostic },
  { name: "余分な道筋", row: { ...proseRow, next: "次へ" }, diagnostic: /next.*検査をまだ書いていない.*だけ/ },
  { name: "外で守る規則の余分な道筋", row: { ...todoRow, ...external }, diagnostic: /next.*検査をまだ書いていない.*だけ/ },
  { name: "空の仕組みの名前", row: { ...proseRow, ...external, enforced_by: "" }, diagnostic: enforcedByDiagnostic },
  { name: "空白だけの仕組みの名前", row: { ...proseRow, ...external, enforced_by: "　 \t" }, diagnostic: enforcedByDiagnostic },
  { name: "複数行の仕組みの名前", row: { ...proseRow, ...external, enforced_by: "必須\nチェック" }, diagnostic: enforcedByDiagnostic },
  { name: "行区切りを含む仕組みの名前", row: { ...proseRow, ...external, enforced_by: "必須\u2028チェック" }, diagnostic: enforcedByDiagnostic },
  { name: "文字列でない仕組みの名前", row: { ...proseRow, ...external, enforced_by: 42 }, diagnostic: enforcedByDiagnostic },
  { name: "手元の検査に enforced_by", row: { ...proseRow, why_prose: localCheck, enforced_by: external.enforced_by }, diagnostic: removeEnforcedBy },
  { name: "機械では決められない規則に enforced_by", row: { ...proseRow, enforced_by: external.enforced_by }, diagnostic: removeEnforcedBy },
  { name: "検査をまだ書いていない規則に enforced_by", row: { ...todoRow, enforced_by: external.enforced_by }, diagnostic: removeEnforcedBy },
  { name: "broken なし", row: { ...proseRow, broken: undefined }, diagnostic: /broken.*不明なら \[\]/ },
  { name: "broken に文字列の番号", row: { ...proseRow, broken: ["#20"] }, diagnostic: /broken.*正の整数/ },
  { name: "broken にゼロ", row: { ...proseRow, broken: [0] }, diagnostic: /broken.*正の整数/ },
  { name: "broken に負の番号", row: { ...proseRow, broken: [-1] }, diagnostic: /broken.*正の整数/ },
  { name: "broken に小数", row: { ...proseRow, broken: [1.5] }, diagnostic: /broken.*正の整数/ },
  { name: "broken に安全な整数の範囲を越えた番号", row: { ...proseRow, broken: [Number.MAX_SAFE_INTEGER + 1] }, diagnostic: /broken.*正の整数/ },
  { name: "broken がリストでない", row: { ...proseRow, broken: 42 }, diagnostic: /broken.*リスト/ },
  { name: "ID に大文字", row: { ...proseRow, id: "RULE-A123" }, diagnostic: /ID.*RULE-.*英小文字・数字.*4文字/ },
  { name: "ID が長すぎる", row: { ...proseRow, id: "RULE-a1234" }, diagnostic: /ID.*RULE-.*英小文字・数字.*4文字/ },
];

// 同じ直し方になる例も、別の ID の診断では通さない。ID 自体の誤りはそのまま使う。
const rows = metadataFailures.map(({ row }, i) => ({
  ...row, id: row.id === proseRow.id ? "RULE-" + String(i).padStart(4, "0") : row.id,
}));
const batch = fixture({ rows: [rootRow, ledgerRow, ...rows] });
const messages = batch.stderr.split(/\n(?=\S)/);
for (const [i, { name, diagnostic }] of metadataFailures.entries()) {
  test(`ファイル名と直し方を示して一覧の不備を拒否する（${name}）`, () => {
    assert.equal(batch.status, 1, batch.stderr);
    const prefix = `rules."${rows[i].id}"`;
    const report = messages.filter(block => block.startsWith(prefix)).join("\n");
    assert.match(report, /config\/instruction-rules\.cue/, prefix);
    assert.match(report, diagnostic, prefix);
  });
}

// この直し方は CUE の診断に続く共通の案内なので、単独で確かめる。
test("ファイル名と直し方を示して一覧の不備を拒否する（定義にない欄）", () => {
  const result = fixture({ rows: [rootRow, ledgerRow, { ...proseRow, extra: true }] });
  assert.equal(result.status, 1, result.stderr);
  assert.ok(result.stderr.includes(proseRow.id), result.stderr);
  assert.match(result.stderr, /config\/instruction-rules\.cue: #Rules にない欄は削除/);
});

test("同じ ID の分類や不備の番号が違えば、ファイル名と直し方を示して拒否する", () => {
  for (const duplicate of [{ ...rootRow, category: "書き方" }, { ...rootRow, broken: [20] }]) {
    const result = fixture({ rows: [...defaultRules, duplicate] });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /RULE-a7k2/);
    assert.match(result.stderr, /config\/instruction-rules\.cue:.*同じ ID.*1件だけ残して/);
  }
});

test("基点に規則一覧がない初回は件数を比較しない", () => {
  const initial = fixture({ rows: [rootRow, ledgerRow, todoRow] });
  assert.equal(initial.status, 0, initial.stderr);
  assert.match(initial.stdout, /3 件、違反 0 件/);

  const invalid = fixture({ rows: [rootRow, ledgerRow, { ...todoRow, next: undefined }] });
  assert.equal(invalid.status, 1, invalid.stderr);
  assert.match(invalid.stderr, /next.*空欄でない1行/);
});

for (const jsonBase of [true, false]) {
  test(`基点の ${jsonBase ? "JSON" : "CUE"} より件数が増えると新しい ID を指して失敗する`, () => {
    const previous = { ...todoRow, id: "RULE-r555" };
    const result = fixture({
      jsonBase, baseRows: [previous],
      rows: [rootRow, ledgerRow, previous, todoRow],
      ledger: "- 変更を確認する。 <!-- RULE-b318 -->\n- 以前から文章で守る。 <!-- RULE-r555 -->\n",
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /config\/instruction-rules\.cue:\d+: RULE-c627:.*基点の 1 件から 2 件/);
    assert.doesNotMatch(result.stderr, /RULE-r555/);
  });
}

test("手元の main よりも CHECK_BASE で指定した基点を優先する", () => {
  const ci = fixture({ checkBaseRows: [rootRow], baseRows: [todoRow], rows: [rootRow, ledgerRow, todoRow] });
  assert.equal(ci.status, 1, ci.stderr);
  assert.match(ci.stderr, /RULE-c627:.*基点の 0 件から 1 件/);
});

test("基点と同数なら ID が入れ替わっても通り、減った場合も通る", () => {
  const previous = { ...todoRow, id: "RULE-r555" };
  const same = fixture({ baseRows: [previous], rows: [rootRow, ledgerRow, todoRow] });
  const fewer = fixture({ baseRows: [previous, todoRow], rows: [rootRow, ledgerRow, todoRow] });
  assert.equal(same.status, 0, same.stderr);
  assert.equal(fewer.status, 0, fewer.stderr);
});

const artifactsRule = { ...rootRow, id: "RULE-g6t8", why_prose: localCheck };
const workflowRule = { ...proseRow, id: "RULE-z9j4" };
const workflowTable = (row: string) => "| 決まり | 理由 | 守らせる所 |\n| --- | --- | --- |\n" + row;
const workflowRow = "| " + mark("資料は手元で確かめる。", workflowRule.id) + " | CI を増やさない | 人のレビュー |";

test("進め方の本文とスキルの番号付きの行は印があるものだけ照合する", () => {
  const guidance = mark("管理者に聞く。", "RULE-t3r8");
  const skill = "1. 図を確認する。\n" + mark("2. 別の読み手に渡す。", "RULE-n6d2") + "\n- 詳しい手順。";
  const rows = [
    ...defaultRules,
    { ...proseRow, id: "RULE-t3r8", assumes: "model", tested_on: [] },
    { ...proseRow, id: "RULE-n6d2", assumes: "model", tested_on: ["previous-1"] },
  ];
  const matching = fixture({ rows, guidance, skill });
  assert.equal(matching.status, 0, matching.stderr);
  assert.match(matching.stdout, /5 件、違反 0 件/);
  const unlisted = fixture({ guidance, skill });
  assert.equal(unlisted.status, 1);
  assert.match(unlisted.stderr, /AGENTS\.md:\d+: RULE-t3r8:.*登録/);
  assert.match(unlisted.stderr, /\.apm\/skills\/issue-pr-artifacts\/SKILL\.md:2: RULE-n6d2:.*登録/);
  const missing = fixture({ rows, guidance, skill: "2. 別の読み手に渡す。" });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /RULE-n6d2: 指示ファイルに ID の付いた行を/);
});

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

test("RULE-g6t8 を「リポジトリの外で守っている」に戻すと、違反を止める仕組みの名前を求める", () => {
  const result = fixture({
    rows: [...defaultRules, { ...artifactsRule, why_prose: external.why_prose }],
    artifacts: mark("- 必須の資料を確かめる。", artifactsRule.id),
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /config\/instruction-rules\.cue/);
  assert.match(result.stderr, /RULE-g6t8/);
  assert.match(result.stderr, enforcedByDiagnostic);
  assert.match(result.stderr, /why_prose を選び直し/);
  assert.match(result.stderr, localCheckDiagnostic);
});

test("Artifacts の節は印付きの規則だけ登録し、中身を説明する箇条は対象にしない", () => {
  const unmarked = "- verification に実際の出力を載せる。";
  const matching = fixture({
    rows: [...defaultRules, artifactsRule, workflowRule],
    workflowGuide: workflowTable(workflowRow),
    artifacts: mark("- 必須の資料を確かめる。", artifactsRule.id) + "\n" + unmarked,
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
