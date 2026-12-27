import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const head = "a".repeat(40);
const base = "b".repeat(40);
const cli = fileURLToPath(new URL("./artifacts-put.ts", import.meta.url));

function run(t: TestContext, name: string, body: string, checkExit = "0") {
  const dir = mkdtempSync(join(tmpdir(), "whyline-artifacts-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const stub = (command: string, script: string) => writeFileSync(join(dir, command), "#!/bin/sh\nset -eu\n" + script,
    { mode: 0o700 });
  stub("git", 'printf "%s\\n" "$TEST_HEAD"');
  stub("mise", 'test "$*" != ""\nprintf "%s" "$*" > "$TEST_DIR/check-call"\nexit "$TEST_CHECK_EXIT"');
  stub("gh", `echo "$*" >> "$TEST_DIR/gh-calls"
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
    encoding: "utf8",
    env: { ...process.env, PATH: dir + ":" + process.env.PATH, TEST_DIR: dir,
      TEST_HEAD: head, TEST_BASE: base, TEST_CHECK_EXIT: checkExit },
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
