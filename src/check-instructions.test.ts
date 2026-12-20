import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

const tester = join(import.meta.dirname, "check-instructions.ts");
const before = "- push の前に `mise run check` を通す。通らない変更は push しない。";
const after = "- CI の必須検査は `check` が守らせる。";
const id = "RULE-a7k2";
const check = { kind: "check", name: "check" };
const view = { kind: "viewpoint", path: "reviews/example.md" };
const prose = { kind: "prose" };
const defaultRules = [{ id, enforcer: check }, { id: "RULE-b318", enforcer: view }, { id: "RULE-c627", enforcer: prose }];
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
};

function fixture(opts: Fixture = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "whyline-instructions-")));
  function write(path: string, contents: string): void {
    writeFileSync(join(root, path), contents);
  }
  try {
    for (const folder of ["src", "ledger", "config", "reviews", ".github/workflows"]) mkdirSync(join(root, folder), { recursive: true });
    copyFileSync(tester, join(root, "src/check-instructions.ts"));
    const task = opts.task ?? "check";
    const job = opts.job ?? "unrelated";
    write("AGENTS.md", rootGuide(opts.rule ?? mark(after)));
    write("ledger/AGENTS.md", opts.ledger ?? "# REQ\n\n- 観点を読む。 <!-- RULE-b318 -->\n");
    write("package.json", '{"type":"module"}');
    write("mise.toml", '[tasks."' + task + '"]\nrun = "echo unused"\n');
    write(".github/workflows/check.yml", "jobs:\n  fixture:\n    name: " + job + "\n");
    write("config/instruction-rules.json", "[\n" + (opts.rows ?? defaultRules).map((row) => JSON.stringify(row)).join(",\n") + "\n]");
    if (opts.reviewFile !== false) write(view.path, "レビューの観点\n");
    const trusted = [process.env.MISE_TRUSTED_CONFIG_PATHS, join(root, "mise.toml")].filter(Boolean).join(delimiter);
    const result = spawnSync(process.execPath, [join(root, "src/check-instructions.ts")], {
      cwd: root, encoding: "utf8", timeout: 30_000,
      env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: trusted },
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
  { name: "指示ファイルにない ID", opts: { rows: [...defaultRules, { id: "RULE-zz99", enforcer: prose }] }, diagnostic: /config\/instruction-rules\.json:5: RULE-zz99:.*一覧から ID を除/ },
  { name: "指示ファイルをまたぐ重複 ID", opts: { ledger: "- 観点を読む。 <!-- RULE-b318 -->\n" + mark(after) + "\n" }, diagnostic: /ledger\/AGENTS\.md:2: RULE-a7k2: AGENTS\.md:5 と重複/ },
  { name: "一覧の重複 ID", opts: { rows: [...defaultRules, { id, enforcer: prose }] }, diagnostic: /config\/instruction-rules\.json:5: RULE-a7k2:.*1件だけ/ },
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


test("リポジトリの指示と一覧の現物を照合する", () => {
  const result = spawnSync(process.execPath, [tester], { encoding: "utf8", timeout: 30_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /違反 0 件/);
});
