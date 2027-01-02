import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { git } from "../../modules/external/git.ts";
import { createRepo } from "./output-diff.ts";

const head = "a".repeat(40);
const base = "b".repeat(40);
const cli = fileURLToPath(new URL("./artifacts-put.ts", import.meta.url));

type Report = { fixes: string[]; figure?: number[]; gone?: string[]; pulls: Record<number, unknown> };
type Repo = { cwd: string; base: string; head: string };

function run(t: TestContext, name: string, body: string, checkExit = "0", report?: Report, repo?: Repo) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-artifacts-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const stub = (command: string, script: string) => writeFileSync(join(dir, command), "#!/bin/sh\nset -eu\n" + script,
    { mode: 0o700 });
  // rev-parse のほかは空を返し、差分のない PR とする。
  if (!repo) stub("git", '[ "$1" != rev-parse ] || printf "%s\\n" "$TEST_HEAD"');
  for (const [number, pull] of Object.entries(report?.pulls ?? {})) {
    writeFileSync(join(dir, "pull-" + number), JSON.stringify(pull));
  }
  stub("mise", `printf "%s" "$*" > "$TEST_DIR/check-call"
printf "途中の出力\\n%s\\n" "$TEST_REPORT"
exit "$TEST_CHECK_EXIT"`);
  stub("gh", `echo "$*" >> "$TEST_DIR/gh-calls"
if [ "$2" = --hostname ]; then
  test "$5" = GET
  cat "$TEST_DIR/pull-\${6##*/}"
  exit
fi
if [ "$2" != -X ]; then
  printf '%s\\t%s\\n' "$TEST_BASE" "$TEST_HEAD"
  exit
fi
test "$3" = PUT
for arg in "$@"; do
  case "$arg" in
    body=@*) cp "\${arg#body=@}" "$TEST_DIR/uploaded";;
    commit_oid=*) printf '%s' "\${arg#commit_oid=}" > "$TEST_DIR/commit";;
  esac
done`);
  const file = join(dir, name === "explainer" ? "explainer.html" : "artifact.md");
  writeFileSync(file, body);
  const { status, stderr } = spawnSync(process.execPath, [cli, "1", name, file], {
    cwd: repo?.cwd, encoding: "utf8",
    env: { ...process.env, PATH: dir + ":" + process.env.PATH, TEST_DIR: dir,
      TEST_HEAD: repo?.head ?? head, TEST_BASE: repo?.base ?? base, TEST_CHECK_EXIT: checkExit,
      TEST_REPORT: JSON.stringify({ fixes: report?.fixes ?? [], figure: report?.figure ?? null, gone: report?.gone ?? [] }) },
  });
  return { status, stderr, dir, file };
}

test("載せるタスクは検査が失敗したら PUT せず、成功した本文に現 head の印を足す", (t) => {
  const html = "<!doctype html><p>変更の説明</p>";
  const fail = run(t, "explainer", html, "1");
  assert.equal(fail.status, 1, fail.stderr);
  assert.match(fail.stderr, /載せませんでした/);
  assert.equal(existsSync(join(fail.dir, "uploaded")), false);
  assert.match(readFileSync(join(fail.dir, "check-call"), "utf8"), /^run explainer:check -- /);

  const pass = run(t, "explainer", html);
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(readFileSync(join(pass.dir, "gh-calls"), "utf8"), /PUT .*\/artifacts\/explainer .*type=embedded_html/);
  const body = readFileSync(join(pass.dir, "uploaded"), "utf8");
  const commit_oid = readFileSync(join(pass.dir, "commit"), "utf8");
  assert.equal(body, `${html}\n<!-- explainer-check: ok ${head} -->\n`);
  assert.equal(commit_oid, head);
  assert.equal(readFileSync(pass.file, "utf8"), html);
});

test("結合の図に照らし合わせる線があれば、分かれた所と変更後のコミットを検査に渡す", t => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-range-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "repo");
  createRepo(cwd, { base: { "a.txt": "a\n" }, change: { "a.txt": "b\n" } });
  const repo = { cwd, base: git(cwd, "rev-parse", "origin/main"), head: git(cwd, "rev-parse", "HEAD") };
  const call = (html: string) => {
    const result = run(t, "explainer", html, "0", undefined, repo);
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(join(result.dir, "check-call"), "utf8").split("explainer.html")[1];
  };
  assert.equal(call("<svg data-deps-map></svg>"), ` --deps ${repo.base} ${repo.head}`);
  assert.equal(call("<svg></svg>"), "");
});

test("PR の本文の「要点」が足りないか、番号が図と違えば、説明ページを載せない", t => {
  const names = ["変わった動き", "弱めた検査", "インターフェース", "次に予定している変更", "AI が自分で決めたこと", "変わった要件と決定"];
  const put = (body: string) => run(t, "explainer", "<p>要点</p>", "0", { fixes: [], figure: [1], pulls: { 1: { ...pull(1, "main", "open"), body } } });
  for (const [body, message] of [["## 動いた証拠\n", /「## 要点」を足して/], ["## 要点\n- **弱めた検査：** 0 件\n", /番号が、PR の本文（なし）と図（①）で違います/]] as const) {
    const { status, stderr, dir } = put(body);
    assert.equal(status, 1, stderr);
    assert.match(stderr, message);
    assert.equal(existsSync(join(dir, "uploaded")), false);
  }
  const right = put(`## 要点\n${names.map(name => `- **${name}：** ① なし`).join("\n")}\n`);
  assert.equal(right.status, 0, right.stderr);
});

const pull = (number: number, ref: string, state: "open" | "merged" | "closed", position?: number, id = 10) => ({
  number, base: { ref }, state: state === "open" ? "open" : "closed",
  merged_at: state === "merged" ? "2026-12-31T00:00:00Z" : null,
  stack: position ? { id, position } : null,
});

test("直す PR は、main 向けも同じ Stack の何段上でも、開いているかマージ済みなら解説を載せる", t => {
  const html = "<p>結合</p>";
  const result = run(t, "explainer", html, "0", {
    fixes: ["2", "3", "4", "5", "6"],
    pulls: {
      1: pull(1, "main", "open", 1),
      2: pull(2, "main", "open"), 3: pull(3, "main", "merged"),
      4: pull(4, "this", "open", 2), 5: pull(5, "above", "open", 3), 6: pull(6, "higher", "merged", 4),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const calls = readFileSync(join(result.dir, "gh-calls"), "utf8");
  for (const number of [1, 2, 3, 4, 5, 6]) assert.match(calls, new RegExp(`GET .*/pulls/${number}\\n`));
  assert.equal(readFileSync(join(result.dir, "uploaded"), "utf8"),
    `${html}\n<!-- explainer-check: ok ${head} -->\n`);
  assert.equal(readFileSync(result.file, "utf8"), html);
});

for (const [name, number, fix, diagnostic] of [
  ["マージせず閉じた PR", "3", pull(3, "main", "closed"), /マージ済み/],
  ["Issue", "3", undefined, /Issue/],
  ["この PR 自身", "1", undefined, /自身/],
  ["無関係のブランチ", "3", pull(3, "other", "open"), /上に積んだ/],
  ["別の Stack の上", "3", pull(3, "other", "merged", 3, 11), /上に積んだ/],
  ["同じ Stack の下", "3", pull(3, "lower", "open", 1), /上に積んだ/],
] as const) {
  test(`直す PR に ${name} を含むと載せない`, t => {
    const result = run(t, "explainer", "<p>結合</p>", "0", {
      fixes: ["2", number],
      pulls: { 1: pull(1, "below", "open", 2), 2: pull(2, "main", "merged"), ...(fix && { 3: fix }) },
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, new RegExp(`直す PR：#${number}`));
    assert.match(result.stderr, diagnostic);
    assert.doesNotMatch(readFileSync(join(result.dir, "gh-calls"), "utf8"), /PUT/);
  });
}

test("日本語が続く 193 バイトの行は GitHub への問い合わせ前に止め、リンクの後ろに空白を入れると載せる", (t) => {
  const link = "[集計](https://github.com/hyt-sasaki/whyline/blob/d8d190d/dev/dashboard/data.ts)";
  const text = "に同じデータを渡して、移動前と移動後で結果が変わらないことを確かめました。";
  const line = link + text;
  assert.equal(line.length, 115);
  assert.equal(Buffer.byteLength(line), 193);
  const fail = run(t, "walkthrough", `結果\n\n${line}`);
  assert.equal(fail.status, 1, fail.stderr);
  assert.match(fail.stderr, /3 行目.*184 バイト/);
  assert.match(fail.stderr, /150 バイト/);
  assert.match(fail.stderr, /リンクの後ろに空白を入れ/);
  assert.equal(existsSync(join(fail.dir, "gh-calls")), false);

  const fixed = `結果\n\n${link} ${text}`;
  const pass = run(t, "walkthrough", fixed);
  assert.equal(pass.status, 0, pass.stderr);
  const calls = readFileSync(join(pass.dir, "gh-calls"), "utf8").trim().split("\n");
  assert.equal(calls.length, 3);
  assert.match(calls[0], /^api repos\/hyt-sasaki\/whyline\/pulls\/1 /);
  assert.equal(calls[1], calls[0]);
  assert.match(calls[2], /PUT .*\/artifacts\/walkthrough .*type=generic/);
  assert.equal(readFileSync(join(pass.dir, "uploaded"), "utf8"), fixed);
  assert.equal(readFileSync(join(pass.dir, "commit"), "utf8"), head);
  assert.equal(existsSync(join(pass.dir, "check-call")), false);
});

test("URL の前の文は数えず、空白までが UTF-8 で 150 バイトなら通し、151 バイトなら止める", (t) => {
  const url = "https://example.com/".padEnd(147, "a") + "例";
  const pass = run(t, "walkthrough", `参照先は${url}　次の文\t${url}\t続き`);
  assert.equal(pass.status, 0, pass.stderr);
  const fail = run(t, "walkthrough", `参照先は${url}a`);
  assert.equal(fail.status, 1, fail.stderr);
  assert.match(fail.stderr, /1 行目.*151 バイト/);
  assert.equal(existsSync(join(fail.dir, "gh-calls")), false);
});

test("HTML の各行で 2 つ目以降の URL も調べ、違反した全行を検査や通信の前に知らせる", (t) => {
  const url = "http://example.org/".padEnd(151, "x");
  const fail = run(t, "explainer", [
    "<p>説明</p>", `<a href="https://example.com/">例</a> <a href="${url}">参照</a>`,
    "", `<p>${url.toUpperCase()}</p>`,
  ].join("\r\n"));
  assert.equal(fail.status, 1, fail.stderr);
  assert.match(fail.stderr, /2 行目/);
  assert.match(fail.stderr, /4 行目/);
  assert.equal(existsSync(join(fail.dir, "gh-calls")), false);
  assert.equal(existsSync(join(fail.dir, "check-call")), false);
});

test("長い data: 画像を含む explainer も検査して載せる", (t) => {
  const html = `<img src="data:image/png;base64,${"A".repeat(6000)}">`;
  const pass = run(t, "explainer", html);
  assert.equal(pass.status, 0, pass.stderr);
  assert.equal(readFileSync(join(pass.dir, "uploaded"), "utf8"), `${html}\n<!-- explainer-check: ok ${head} -->\n`);
});

test("同じ値を書いた組に答えがなければ、組と書き方を示して載せず、答えを書くと載せる", t => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-same-values-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "repo");
  createRepo(cwd, { base: { "src/a.json": '"dist/shared-name"' }, change: { "dev/b.ts": 'const name = "dist/shared-name";' } });
  const repo = { cwd, base: git(cwd, "rev-parse", "origin/main"), head: git(cwd, "rev-parse", "HEAD") };
  const fail = run(t, "explainer", "<p>説明</p>", "0", undefined, repo);
  assert.equal(fail.status, 1, fail.stderr);
  assert.match(fail.stderr, /dev\/b\.ts と src\/a\.json\n {2}dist\/shared-name\n/);
  assert.match(fail.stderr, /載せませんでした[^]*<li>[^]*結合：②[^]*関係ない：/);
  assert.doesNotMatch(readFileSync(join(fail.dir, "gh-calls"), "utf8"), /PUT/);

  const answer = "<details><summary>同じ値を書いた場所</summary><ul><li>dev/b.ts と src/a.json 関係ない：別の物の名前</li></ul></details>";
  const pass = run(t, "explainer", answer, "0", undefined, repo);
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(readFileSync(join(pass.dir, "uploaded"), "utf8"), /同じ値を書いた場所/);
});

test("消した、飛ばした、隠した検査が「要点」の図になければ、足りない名前を全部示して載せず、そろうと載せる", t => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-lost-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "repo");
  const cases = (...names: string[]) => names.map(name => `${name}, () => { run(${name.length}); });\n`).join("");
  createRepo(cwd, {
    base: { "dev/gone.test.ts": cases('test("a"'), "dev/move.test.ts": cases('test("移す"'), "dev/b.test.ts": cases('test("消すテスト"', 'test("飛ばす  もののテスト"', 'test("変える"'), "rules/a.rq": "a\n" },
    change: { "dev/moved.test.ts": cases('test("移す"'), "dev/b.test.ts": cases('test.skip("飛ばす  もののテスト"', 'test("変えた"'), ".gitignore": "acceptance/a.test.ts\n" },
  });
  git(cwd, "rm", "-q", "dev/gone.test.ts", "dev/move.test.ts", "rules/a.rq");
  git(cwd, "-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture");
  const repo = { cwd, base: git(cwd, "rev-parse", "origin/main"), head: git(cwd, "rev-parse", "HEAD") };
  const names = ["dev/gone.test.ts（1 行）", "dev/b.test.ts「消すテスト」（1 行）", "dev/b.test.ts「飛ばす もののテスト」（skip、1 行）", "acceptance/a.test.ts（.gitignore）", "rules/a.rq"];
  const put = (...gone: string[]) => run(t, "explainer", "<p>説明</p>", "0", { fixes: [], gone, pulls: {} }, repo);

  // 消したものと名前が似ていても、同じ名前とはみなさない。
  const none = put("old/dev/gone.test.ts（1 行）", "rules/a.rq を変えた");
  assert.equal(none.status, 1, none.stderr);
  assert.deepEqual(none.stderr.split("\n").filter(line => line.startsWith("- ")), names.map(name => `- ${name}`));
  assert.match(none.stderr, /5 件あるため、載せませんでした[^]*summary:diff[^]*class が gone/);
  assert.equal(existsSync(join(none.dir, "uploaded")), false);
  const all = put(...names.map(name => name.replace(" ", "\n  ")));
  assert.equal(all.status, 0, all.stderr);
});
