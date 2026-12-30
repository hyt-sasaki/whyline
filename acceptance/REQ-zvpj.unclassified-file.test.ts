// REQ-zvpj：paths.cue に分類を書き始めたら、どの分類にも当たらないファイルを違反にする。
// 防ぐ失敗：フォルダー名の書き間違いや書き忘れで、検査側と実装側を混ぜた変更（REQ-2cmn）が見逃される。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, GROUP, KIT, REQ, assertClean, check, ledger, makeRepo, violations } from "./run.ts";

test("分類に当たらないファイルは、いちばん上のフォルダーごとに 1 件の違反になる", async (t) => {
  const cases: (Setup & { name: string; reported: string[] })[] = [
    {
      name: "フォルダー名を書き間違えた",
      paths: { "src/": "impl", "rulse/": "check" },
      files: ["src/a.ts", "rules/a.rq", "rules/b/c.rq"],
      reported: ["rules/"],
    },
    {
      name: "ルートのファイル名を書き間違えた",
      paths: { "mise.tml": "hard" },
      files: ["mise.toml"],
      reported: ["mise.toml"],
    },
    {
      name: "フォルダー名の最後の / を忘れた",
      paths: { src: "impl" },
      files: ["src/a.ts"],
      reported: ["src/"],
    },
  ];
  for (const { name, reported, ...setup } of cases) {
    await t.test(name, () => assert.deepEqual(unclassified(repository(setup)), reported));
  }
});

test("分類を書き忘れると、違反の文に、場所、直すファイル、選べる 5 つの分類が出る", () => {
  const files = ["src/a.ts", ".github/workflows/ci.yml", "設計/メモ.md", "Makefile"];
  const found = findings(repository({ paths: { "src/": "impl" }, files }));

  assert.deepEqual(found.map(({ id }) => id).sort(), [".github/", "Makefile", "設計/"]);
  for (const { id, message, fix } of found) {
    assert.ok(message.includes(id), message);
    for (const part of [id, "ledger/paths.cue", "impl", "check", "hard", "contract", "free"]) {
      assert.ok(fix.includes(part), `直し方に ${part} がない：${fix}`);
    }
    assert.ok(!fix.includes("PR"), fix);
  }
});

test("新しいフォルダーは、分類を先に入れれば、ファイルを後から入れても通る", () => {
  const files = ["packages/app/a.ts"];
  assert.deepEqual(unclassified(repository({ paths: {}, files })), ["packages/"]);

  assertClean(check(repository({ paths: { "packages/": "impl" }, files: [] })), "分類だけ");
  assertClean(check(repository({ paths: { "packages/": "impl" }, files })), "分類とファイル");
});

test("中のフォルダーを別の分類にするときは、外側を先に分類すれば、ファイルを先に入れても通る", () => {
  const files = ["packages/app/a.ts", "packages/web/a.ts", "packages/rules/a.rq"];
  assert.deepEqual(unclassified(repository({ paths: { "packages/rules/": "check" }, files })), ["packages/"]);

  assertClean(check(repository({ paths: { "packages/": "impl" }, files })), "外側の分類だけ");
  assertClean(check(repository({ paths: { "packages/": "impl", "packages/rules/": "check" }, files })), "中の分類も足した");
});

test("コミットするまでは、分類のないファイルがあっても違反にしない", () => {
  // GIVEN 分類のない note.md を置き、まだコミットしていない
  const repo = repository({ paths: {}, files: [] });
  writeFileSync(join(repo, "note.md"), "\n");
  // THEN 違反にならない
  assertClean(check(repo), "コミットの前");

  // WHEN コミットする
  commitAll(repo);
  // THEN note.md が違反になる
  assert.deepEqual(unclassified(repo), ["note.md"]);
});

test("変更の種類（kinds）を書いても、分類（paths）が 1 行もなければ違反にしない", () => {
  const kindsOnly = { kinds: { "src/": "product" }, files: ["src/a.ts"] };
  assertClean(check(repository({ paths: "書かない", ...kindsOnly })));

  assert.deepEqual(unclassified(repository({ paths: {}, ...kindsOnly })), ["src/"]);
});

test("whyline init が作る分類には、多くのリポジトリにあるファイルが入っている", () => {
  const common = [
    "README.md", "LICENSE", ".gitignore", "AGENTS.md", "CLAUDE.md",
    ".github/workflows/ci.yml", ".claude/settings.json", ".codex/hooks.json", ".agents/skills/a/SKILL.md",
    "package.json", "package-lock.json", "tsconfig.json", "apm.yml", "apm.lock.yaml",
  ];
  const repo = makeRepo(Object.fromEntries([...common, "unusual.txt"].map((path) => [path, "{}\n"])));
  execFileSync(process.execPath, [join(KIT, "src/main.ts"), "init"], { cwd: repo });
  commitAll(repo);

  assert.deepEqual(unclassified(repo), ["unusual.txt"]);
});

// ---- 準備と読み取り ----

type Setup = { paths: Record<string, string> | "書かない"; kinds?: Record<string, string>; files: string[] };

/** files をコミットしたリポジトリ。ledger/ の分類は、どの例でも書いてあるので省く。 */
function repository({ paths, kinds = {}, files }: Setup): string {
  const rows = (field: string, values: Record<string, string>) =>
    Object.entries(values).map(([prefix, value]) => `${field}: "${prefix}": "${value}"`);
  const classes = paths === "書かない" ? [] : rows("paths", { "ledger/": "contract", ...paths });
  return makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    "ledger/paths.cue": ledger(...classes, ...rows("kinds", kinds)),
    ...Object.fromEntries(files.map((path) => [path, "\n"])),
  });
}

function commitAll(repo: string): void {
  execFileSync("git", ["add", "-A"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "change"], { cwd: repo });
}

/** whyline check が止まることを確かめ、REQ-zvpj の違反を返す。 */
function findings(repo: string) {
  const run = check(repo);
  const output = [run.stderr, ...run.lines].join("\n");
  assert.equal(run.status, 1, output);
  const hits = violations(run).filter(({ rule }) => rule === "REQ-zvpj");
  assert.notEqual(hits.length, 0, output);
  return hits;
}

/** 分類がないと言われた場所。 */
const unclassified = (repo: string) => findings(repo).map(({ id }) => id).sort();
