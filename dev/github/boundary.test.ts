import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

function targets(paths: string[]): string[] {
  const files = paths.filter(file => file &&
    !file.startsWith("dev/github/") && !file.startsWith(".github/") &&
    !file.startsWith(".agents/") && !file.startsWith(".claude/") &&
    !(file.startsWith("dev/") && file.endsWith(".test.ts")) &&
    !/\.(?:md|markdown)$/i.test(file) && !/(?:^|\/)mise\.lock$/.test(file));
  assert.ok(files.length, "GitHub 専用の名前を検査するファイルがありません。git ls-files と除外条件を確認してください。");
  return files;
}

const workflow = "workflow の env で一般の名前に移して渡す（例：CHECK_BASE）";
const dev = "dev/github/ の関数を使う。なければ足す";
const product = "製品は GitHub を直接知らない。読み出し先は差し替えられる形にする（DEC-m3kv）";

// 名前を探す。文字列をつないで意図的に避ける書き方はレビューで見る。
const githubName = /\b(?:GITHUB|GH)_\w+|\bapi\.github\.com\b|(["'`])gh\1|\bgh[ \t]+[a-z-][\w-]*|@(?:octokit|actions)\/[\w.-]+/g;

function violations(file: string, source: string): string[] {
  const fix = file === "mise.toml" ? workflow : file.startsWith("dev/") ? dev : product;
  const errors: string[] = [];
  for (const [i, line] of source.split(/\r\n?|\n/).entries()) {
    for (const match of line.matchAll(githubName)) {
      errors.push(`${file}:${i + 1}:${match.index + 1}: ${match[0]}: ${fix}`);
    }
  }
  return errors;
}

test("GitHub 専用の名前は dev/github/ と .github/ に置く", () => {
  const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", timeout: 15_000 });
  const files = targets(tracked.split("\0"));
  const errors = files.flatMap(file => violations(file, readFileSync(file, "utf8")));
  if (errors.length) assert.fail(errors.join("\n"));
});

test("変数、コマンド、API とパッケージを場所と直し方つきで示す", () => {
  for (const [file, source, found, fix] of [
    ["mise.toml", '${GITHUB_BASE_REF:+--base "origin/$GITHUB_BASE_REF"}', "GITHUB_BASE_REF", workflow],
    ["src/read.ts", "process.env.GITHUB_BASE_REF", "GITHUB_BASE_REF", product],
    ["src/read.ts", "const { GITHUB_HEAD_REF } = process.env", "GITHUB_HEAD_REF", product],
    ["src/run.ts", 'execFileSync("gh", args)', '"gh"', product],
    ["src/read.ts", 'fetch("https://api.github.com/repos/a/b")', "api.github.com", product],
    ["src/read.ts", 'import { Octokit } from "@octokit/rest"', "@octokit/rest", product],
    ["apm/.apm/hooks/session-start.cjs", 'execSync("gh pr view")', "gh pr", product],
    ["src/template/mise.toml", 'run = "gh issue list"', "gh issue", product],
    ["acceptance/run.test.ts", '"gh"', '"gh"', product],
    ["dev/new.ts", "process.env.GH_TOKEN", "GH_TOKEN", dev],
    ["dev/new.ts", 'import core from "@actions/core"', "@actions/core", dev],
  ]) {
    assert.deepEqual(targets([file]), [file]);
    assert.equal(violations(file, "\n" + source)[0], `${file}:2:${source.indexOf(found) + 1}: ${found}: ${fix}`);
  }
});

test("workflow のトークン、代役、説明やリンクは通し、新しいフォルダも調べる", () => {
  const examples = new Map([
    [".github/workflows/check.yml", "GITHUB_TOKEN"], ["dev/github/api.ts", '"gh"'], ["dev/tools/run.test.ts", '"gh"'],
    ["README.md", "gh api"], ["mise.lock", "api.github.com"], ["src/template/mise.lock", "api.github.com"],
    [".agents/settings.json", '"GH_TOKEN"'], [".claude/hooks/run.sh", "gh pr view"],
    ["mise.toml", "${CHECK_BASE}"], ["src/template/mise.toml", '"github:microsoft/apm" = "0.39"'],
    ["src/links.ts", '"https://github.com/hyt-sasaki/whyline"'], ["dev/dashboard/turn.ts", "// gh のエラー本文"],
    ["new/tools/check.sh", "git status"],
  ]);
  const files = targets([...examples.keys()]);
  assert.deepEqual(files, ["mise.toml", "src/template/mise.toml", "src/links.ts", "dev/dashboard/turn.ts", "new/tools/check.sh"]);
  for (const file of files) assert.deepEqual(violations(file, examples.get(file)!), []);
});

test("追跡ファイルがない場合も、すべて除外される場合も合格にしない", () => {
  for (const files of [[""], ["README.md", "dev/example.test.ts", ""]]) {
    assert.throws(() => targets(files), /検査するファイルがありません/);
  }
});
