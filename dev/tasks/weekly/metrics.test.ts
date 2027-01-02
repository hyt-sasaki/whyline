import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { recordWeekly, type WeeklyRun } from "./audit-weekly.ts";
import { repo } from "../../modules/github/api.ts";
import { readGetPath } from "../../modules/github/fake-github.ts";

const sunday = "2026-12-20T14:59:59Z";
const monday = "2026-12-20T15:00:00Z";
const cli = join(import.meta.dirname, "metrics.ts");
const issue = (number: number, created_at: string) => ({ number, created_at });
const pr = (number: number, merged_at: string | null) => ({
  number, created_at: sunday, state: "closed", pull_request: { merged_at },
});
const labels = [{ name: "inconsistency" }, { name: "gate-override" }];

function audit(startedAt: string, checkMs: number, whylineCheckMs: number): WeeklyRun {
  return {
    version: 1, ref: "origin/main", commit: "a".repeat(40), startedAt, checkMs, whylineCheckMs,
    tests: [{ id: ["one.test.ts", ["a"], 1], durationMs: 1 }],
  };
}

// #376 の旧報告は週次点検の出力から独立した入力例として残す。
function legacyReport({ commit, startedAt, checkMs, whylineCheckMs }: WeeklyRun): string {
  return [
    `main \`${commit}\`（${startedAt}）`,
    `\`mise run check\` 全体 ${checkMs} ms（テスト 1 件）、うち \`whyline check\` ${whylineCheckMs.toFixed(0)} ms`,
    "",
    `<!-- whyline-weekly-durations: {"version":1,"ref":"origin/main","commit":"${commit}","startedAt":"${startedAt}","tests":[[["one.test.ts",["a"],1],1]]} -->`,
  ].join("\n");
}

// 履歴と GitHub の応答はテストごとに分け、子プロセスには mise が用意したコンパイルキャッシュだけを引き継ぐ。
function cliEnv(dir: string, timezone: string) {
  return { PATH: dir + ":" + process.env.PATH, TZ: timezone, NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE };
}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-metrics-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", dir]);
  const history = join(dir, ".git", "whyline-weekly.jsonl");
  // 固定した日時と GitHub の応答を、集計コマンドの子プロセスだけで使う。
  writeFileSync(join(dir, "clock.mjs"), 'Date.now = () => Date.parse("2026-12-22T00:00:00Z");');
  writeFileSync(join(dir, "gh"), `#!/bin/sh
set -eu
${readGetPath}
case "$path" in
  'repos/${repo}/labels?per_page=100&page='*) key=labels ;;
  'repos/${repo}/issues?state=all&labels=inconsistency&'*'per_page=100&page='*) key=issues ;;
  'repos/${repo}/issues?state=closed&labels=gate-override&'*'per_page=100&page='*) key=prs ;;
  *) exit 1 ;;
esac
page="$key-\${path##*=}"
echo "$page" >> calls
cat "$page"
`, { mode: 0o700 });
  const page = (name: string, rows: unknown) => writeFileSync(join(dir, name), JSON.stringify(rows));
  page("labels-1", labels);
  page("issues-1", []);
  page("prs-1", []);
  const run = (status: 0 | 1, ...args: string[]) => {
    const result = spawnSync(process.execPath, ["--import", "./clock.mjs", cli, ...args], {
      cwd: dir, encoding: "utf8", env: cliEnv(dir, "America/Los_Angeles"),
    });
    assert.equal(result.status, status, result.stderr);
    if (!status) return result.stdout;
    assert.equal(result.stdout, "");
    return result.stderr;
  };
  return { dir, history, page, run, calls: () => readFileSync(join(dir, "calls"), "utf8").trim().split("\n") };
}

for (const missing of [["inconsistency"], ["gate-override"], ["inconsistency", "gate-override"]]) {
  test(`未登録の ${missing.join("、")} だけを挙げ、集計前に管理者による作成を案内する`, (t) => {
    const { page, run, calls } = fixture(t);
    page("labels-1", labels.filter(({ name }) => !missing.includes(name)));
    const message = run(1);
    assert.match(message, /未登録/);
    assert.match(message, /管理者.*作成/);
    assert.ok(message.includes(`https://github.com/${repo}/labels`));
    for (const { name } of labels) assert.equal(message.includes(name), missing.includes(name));
    assert.deepEqual(calls(), ["labels-1"]);
  });
}

test("報告書を読む前にラベルを確認する。ヘルプには GitHub への接続が要らない", (t) => {
  const { page, run, calls } = fixture(t);
  page("labels-1", []);
  const help = run(0, "--help");
  assert.match(help, /inconsistency.*gate-override/);
  assert.match(help, /mise run metrics -- durations\.jsonl/);
  assert.match(run(1, "存在しない報告書.md"), /未登録/);
  assert.deepEqual(calls(), ["labels-1"]);
});

test("ラベルの 2 ページ目で両方がそろい、対象がなければ 0 件と表示する", (t) => {
  const { page, run, calls } = fixture(t);
  page("labels-1", [...Array.from({ length: 99 }, (_, i) => ({ name: String(i) })), labels[0]]);
  page("labels-2", [labels[1]]);
  assert.deepEqual(run(0).split("\n").filter(line => line.startsWith("| 20")), [
    "| 2026-12-14 | 0 | 0 | 0 | 記録なし | 記録なし |",
    "| 2026-12-21 | 0 | 0 | 0 | 記録なし | 記録なし |",
  ]);
  assert.deepEqual(calls(), ["labels-1", "labels-2", "issues-1", "prs-1"]);
});

test("ラベル一覧を途中で取得できなければ、未登録と決めずに終了する", (t) => {
  const { page, run, calls } = fixture(t);
  page("labels-1", Array.from({ length: 100 }, (_, i) => ({ name: String(i) })));
  // labels-2 がないため、模擬の gh は失敗する。
  const message = run(1);
  assert.match(message, /GitHub の GET repos\/\S+\/labels.*page=2/);
  assert.doesNotMatch(message, /未登録|作成/);
  assert.deepEqual(calls(), ["labels-1", "labels-2"]);
});

test("ラベル名のない応答は一覧の異常として扱う", (t) => {
  const { page, run } = fixture(t);
  page("labels-1", [{}]);
  const message = run(1);
  assert.match(message, /ラベル.*読み取れません/);
  assert.doesNotMatch(message, /未登録|作成/);
});

test("マージせずに閉じた PR を止めすぎに数えない", (t) => {
  const { page, run } = fixture(t);
  page("prs-1", [pr(1, null)]);
  assert.match(run(0), /2026-12-14 \| 0 \| 0 \|/);
});

test("日本時間の日曜最終秒と月曜 0 時を分け、Issue は作成週、PR はマージ週にだけ数える", (t) => {
  const { page, run } = fixture(t);
  const closed = { ...issue(1, sunday), state: "closed" };
  const open = { ...issue(2, monday), state: "open" };
  page("issues-1", [closed, open, open, pr(3, monday)]);
  page("prs-1", [closed, pr(3, monday), pr(3, monday), pr(4, null)]);
  const table = run(0);
  assert.match(table, /2026-12-14 \| 1 \| 0 \|/);
  assert.match(table, /2026-12-21 \| 1 \| 1 \|/);
});

test("Issue と PR のどちらも 2 ページ目の重複を除き、新しい番号を数える", (t) => {
  const { page, run } = fixture(t);
  const issues = Array.from({ length: 100 }, (_, i) => issue(100 + i, sunday));
  const prs = Array.from({ length: 100 }, (_, i) => pr(200 + i, monday));
  page("issues-1", issues);
  page("issues-2", [issues[99], issue(300, monday)]);
  page("prs-1", prs);
  page("prs-2", [prs[99], pr(400, sunday)]);
  const table = run(0);
  assert.match(table, /2026-12-14 \| 100 \| 1 \|/);
  assert.match(table, /2026-12-21 \| 1 \| 100 \|/);
});

test("PR 一覧の取得が途中で失敗したら、取得済みの Issue も表に出さない", (t) => {
  const { page, run } = fixture(t);
  page("issues-1", [issue(1, sunday)]);
  page("prs-1", Array.from({ length: 100 }, (_, i) => pr(2 + i, monday)));
  assert.match(run(1), /GitHub の GET repos\/\S+\/issues.*gate-override.*page=2/);
});

test("履歴と報告書の重複を除き、週内で最後に始めた点検の二つの時間を表示する", async (t) => {
  const { dir, history, run } = fixture(t);
  const current = audit(monday, 9000, 420.5);
  await recordWeekly(history, current, true);
  const first = legacyReport(current);
  const last = legacyReport(audit("2026-12-21T09:00:00Z", 10000, 450));
  writeFileSync(join(dir, "前回の 報告書.md"), first.replaceAll("\n", "\r\n"));
  writeFileSync(join(dir, "今回.md"), last);
  const saved = readFileSync(history, "utf8");
  assert.match(run(0, "前回の 報告書.md"), /2026-12-21 \| 0 \| 0 \| 1 \| 421 \| 9000/);
  const table = run(0, "前回の 報告書.md", "今回.md", "今回.md");
  assert.match(table, /2026-12-21 \| 0 \| 0 \| 2 \| 450 \| 10000/);
  assert.equal(run(0, "今回.md", "前回の 報告書.md"), table);
  assert.equal(readFileSync(history, "utf8"), saved);
  assert.equal(readFileSync(join(dir, "今回.md"), "utf8"), last);
});

test("履歴のないクローンでも報告書を読める。記録のない週と実測 0 ms を区別する", (t) => {
  const { dir, history, run } = fixture(t);
  writeFileSync(join(dir, "前回.md"), legacyReport(audit("2026-12-06T14:59:59Z", 5000, 300)));
  writeFileSync(join(dir, "今回.md"), legacyReport(audit(sunday, 0, 0)));
  const table = run(0, "前回.md", "今回.md");
  assert.match(table, /2026-12-07 \| 0 \| 0 \| 0 \| 記録なし \| 記録なし/);
  assert.match(table, /2026-12-14 \| 0 \| 0 \| 1 \| 0 \| 0/);
  assert.equal(existsSync(history), false);
});

test("週次点検が書いた durations.jsonl だけを別のクローンに渡すと、2 つの時間を集計できる", (t) => {
  const source = fixture(t);
  const { dir, history, run } = fixture(t);
  // 検査の開始を clock.mjs が返す終了時刻の 9 秒前に固定し、点検コマンドに記録を書かせる。
  const current = audit("2026-12-21T23:59:51.000Z", 9000, 420.5);
  writeFileSync(join(source.dir, "mise"), `#!/bin/sh
set -eu
echo '${current.commit}' > "$WHYLINE_WEEKLY_DIR/commit"
touch -t 202612212359.51 "$WHYLINE_WEEKLY_DIR/commit"
echo '${current.whylineCheckMs}' > "$WHYLINE_WEEKLY_DIR/whyline-ms"
echo '${JSON.stringify(current.tests)}' > "$WHYLINE_WEEKLY_DIR/tests.jsonl"
`, { mode: 0o700 });
  execFileSync(process.execPath, ["--import", "./clock.mjs", join(import.meta.dirname, "audit-weekly.ts")], {
    cwd: source.dir, stdio: "pipe", env: cliEnv(source.dir, "UTC"),
  });
  assert.deepEqual(JSON.parse(readFileSync(source.history, "utf8")), current);
  const file = join(dir, "durations.jsonl");
  copyFileSync(join(source.dir, ".git", "whyline-weekly", current.startedAt, "durations.jsonl"), file);
  assert.equal(existsSync(history), false);
  const table = run(0, "durations.jsonl");
  assert.match(table, /2026-12-21 \| 0 \| 0 \| 1 \| 421 \| 9000 \|/);
  assert.match(table, /mise run metrics -- durations\.jsonl/);
  assert.equal(existsSync(history), false);
});

test("同じ点検でミリ秒に丸めても時間が違うときは表を出さない", async (t) => {
  const { dir, history, run } = fixture(t);
  const current = audit(monday, 9000, 420.5);
  await recordWeekly(history, current, true);
  const report = legacyReport(current);
  writeFileSync(join(dir, "不一致.md"), report.replace("421 ms", "422 ms"));
  assert.match(run(1, "不一致.md"), /同じ点検で所要時間が一致しません/);
});
