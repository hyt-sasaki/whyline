import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { readPrevious, recordWeekly, weeklyModelRules, type WeeklyRun } from "./audit-weekly.ts";
import { repo } from "../../modules/github/api.ts";
import { readGetPath } from "../../modules/github/fake-github.ts";
import { weeklyEnv, type TestTime } from "./weekly-reporter.ts";

function temporary(t: TestContext): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "whyline-weekly-test-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// 同じ履歴に何回も書けるように、点検ごとに開始日時を分ける。
let start = Date.parse("2026-12-20T00:00:00Z");
const nextStart = () => new Date(start++).toISOString();

function run(...tests: TestTime[]): WeeklyRun {
  return {
    version: 1, ref: "origin/main", commit: "a".repeat(40), startedAt: nextStart(),
    checkMs: 9000, whylineCheckMs: 400, tests,
  };
}

function timing(file: string, durationMs: number): TestTime {
  return { id: [file, ["same"], 1], durationMs };
}

async function files(...args: Parameters<typeof recordWeekly>) {
  const { paths, summary } = await recordWeekly(...args);
  const [history, current, success] = args;
  const dir = join(dirname(history), "whyline-weekly", current.startedAt);
  const names = success ? ["summary.md", "details.md", "durations.jsonl"] : ["summary.md", "details.md"];
  assert.deepEqual(paths.toSorted(), names.map(name => join(dir, name)).sort());
  assert.deepEqual(readdirSync(dir).sort(), names.toSorted());
  assert.equal(readFileSync(join(dir, "summary.md"), "utf8"), summary);
  assert.match(summary, /`details\.md`/);
  return { summary, details: readFileSync(join(dir, "details.md"), "utf8"), durations: join(dir, "durations.jsonl") };
}

function sourceRepo(t: TestContext) {
  const cwd = temporary(t);
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-q", "-b", "main");
  const history = join(cwd, ".git", "whyline-weekly.jsonl");
  function write(path: string, lines: number | string) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), typeof lines === "string" ? lines : "/* comment\n * only */\n\n" + "void 0; // code\n".repeat(lines));
  }
  function save() {
    git("add", "src");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "source");
    return { ...run(timing("a", 1)), commit: git("rev-parse", "HEAD") };
  }
  return { cwd, history, write, save, git };
}

test("前回の報告の commit から場所別に数え直し、2 割を超えた場所だけに対応を求める", async (t) => {
  const { cwd, history, write, save } = sourceRepo(t);
  write("src/kernel/core.ts", 100);
  write("src/external/io.ts", 100);
  write("src/empty/file.ts", 0);
  write("src/old/deleted.ts", 40);
  const first = { ...save(), checkMs: 8200 };
  const { details: initial, summary: firstSummary, durations } = await files(history, first, true);
  assert.match(firstSummary, /気をつける点はありません/);
  assert.doesNotMatch(firstSummary, /前回|2 割|所要時間が長い/);
  assert.match(initial, /src\/kernel\/.*100.*—/);
  assert.doesNotMatch(initial, /理由か、分ける案を書く|上位 3 件/);
  // 前回の行数は記録の commit から数え直す。手元にある、より新しい点検には左右されない。
  write("src/kernel/core.ts", 120);
  write("src/external/io.ts", 121);
  write("src/empty/file.ts", 3);
  write("src/new/sub/a|b.ts", 30);
  rmSync(join(cwd, "src/old/deleted.ts"));
  const current = save();
  write("src/kernel/core.ts", 999);
  const local = await files(history, current, true);
  const replay = { ...current, startedAt: nextStart() };
  const { details: report, summary, durations: latest } = await files(history, replay, true, readPrevious(durations));
  assert.equal(report, local.details.replace(current.startedAt, replay.startedAt));
  assert.equal(summary, local.summary.replace(current.startedAt, replay.startedAt));
  assert.match(summary, /前回の main .*全体 8200 ms/);
  assert.match(summary, /2 割を超えて増えた場所.*src\/external\/.*100 行 → 121 行/);
  assert.doesNotMatch(summary, /src\/kernel|src\/empty|src\/new|src\/old|気をつける点はありません/);
  assert.match(report, /src\/kernel\/.*120.*\+20/);
  assert.match(report, /src\/external\/.*121.*\+21.*理由か、分ける案を書く/);
  assert.equal(report.match(/理由か、分ける案を書く/g)?.length, 1);
  assert.match(report, /src\/empty\/.*\+3.*前回 0 行/);
  assert.match(report, /src\/new\/.*30.*\+30/);
  assert.match(report, /src\/old\/.* 0 .* -40/);
  assert.deepEqual(report.split("\n").filter(line => line.startsWith("- <code>src/")), [
    "- <code>src/old/deleted.ts</code>　-40 行",
    "- <code>src/new/sub/a&#124;b.ts</code>　+30 行",
    "- <code>src/external/io.ts</code>　+21 行",
  ]);
  assert.deepEqual(readFileSync(history, "utf8").trim().split("\n").map(line => JSON.parse(line) as unknown), [first, current, replay]);
  assert.equal(readPrevious(latest).commit, current.commit);
});

test("前回と同じ行数、前回の commit 不明、今回の未集計を区別する", async (t) => {
  const { history, write, save } = sourceRepo(t);
  write("src/external/io.ts", 121);
  const current = save();
  const { durations } = await files(history, current, true);
  const { details: same, summary } = await files(history, { ...current, startedAt: nextStart() }, true);
  assert.match(summary, /気をつける点はありません/);
  assert.doesNotMatch(summary, /増えたテスト|2 割|未集計/);
  assert.match(same, /行数が変わったファイルはありません/);
  assert.doesNotMatch(same, /理由か、分ける案を書く/);
  const { details: unknown, summary: missingBefore } = await files(history, { ...current, startedAt: nextStart() }, true,
    { ...readPrevious(durations), commit: "f".repeat(40) });
  assert.match(missingBefore, /未集計.*場所ごとの行数.*前回/);
  assert.match(unknown, /前回の commit .*差は不明/);
  assert.match(unknown, /src\/external\/.*121.*—/);
  assert.doesNotMatch(unknown, /理由か、分ける案を書く|上位 3 件/);
  const { details: missing, summary: missingNow, durations: saved } = await files(history,
    { ...current, commit: "f".repeat(40), startedAt: nextStart() }, true);
  assert.match(missingNow, /未集計.*場所ごとの行数/);
  assert.match(missing, /未集計です。今回の commit/);
  assert.doesNotMatch(missing, /src\/external\/|理由か、分ける案を書く|上位 3 件/);
  assert.equal(readPrevious(saved).commit, "f".repeat(40));
});

test("過去のツールは実行せずにその版の分類を読み、増減の幅が同じならパス順で示す", async (t) => {
  const { history, write, save } = sourceRepo(t);
  const tool = "src/tools/extra.ts";
  write(tool, 'export const meta = { category: "guard" };\nthrow new Error("do not run");');
  write("src/b.ts", 2);
  write("src/a.ts", 1);
  await recordWeekly(history, save(), true);
  write(tool, 'export const meta = { category: "query" };\nthrow new Error("do not run");');
  write("src/b.ts", 1);
  write("src/a.ts", 2);
  const { details: report } = await files(history, save(), true);
  assert.match(report, /<code>L1<\/code>.* 0 .* -2/);
  assert.match(report, /src\/tools\/.* 2 .* \+2/);
  assert.match(report, /src\/a\.ts<\/code>　\+1 行\n- <code>src\/b\.ts<\/code>　-1 行/);
  assert.doesNotMatch(report, /extra\.ts|理由か、分ける案を書く/);
});

test("点検した版で未検証のモデルを規則ごとに毎週示し、すべて確かめたら手順も見出しも出さない", async (t) => {
  const cwd = temporary(t);
  const config = "config/instruction-rules.cue";
  const schema = readFileSync(join(import.meta.dirname, "../../..", config), "utf8").split("\nmodels:", 1)[0];
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-q", "-b", "main");
  mkdirSync(join(cwd, "config"));
  function save(models: string[], first: string[], second: string[]): string {
    const common = { category: "進め方", why_prose: "機械では決められない", broken: [] };
    writeFileSync(join(cwd, config), [
      schema, "models: " + JSON.stringify(models),
      'rules: "RULE-a123": ' + JSON.stringify({ ...common, assumes: "model", tested_on: first }),
      'rules: "RULE-b456": ' + JSON.stringify({ ...common, assumes: "model", tested_on: second }),
      'rules: "RULE-c789": ' + JSON.stringify({ ...common, assumes: "project" }),
    ].join("\n"));
    git("add", config);
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "rules");
    return git("rev-parse", "HEAD");
  }
  const old = ["alpha-0", "alpha-1"];
  const active = ["alpha-1", "alpha-2"];
  const before = save(["alpha-1"], old, old);
  const added = save(active, old, old);
  const partial = save(active, [...old, "alpha-2"], old);
  const done = save(active, [...old, "alpha-2"], active);
  const views = { summary: ["レビューの項目の抜け 1 件"], details: "## 観点の見直し\n\n項目の抜け 1 件（#12）" };
  const history = join(cwd, "history");
  for (const commit of [before, done]) assert.deepEqual(weeklyModelRules(commit, cwd), { summary: [], details: "" });
  for (const startedAt of ["2026-12-20T00:00:00Z", "2026-12-27T00:00:00Z"]) {
    const current = { ...run(timing("a", 1)), commit: added, startedAt };
    const { details: report, summary } = await files(history, current, true, undefined, views, weeklyModelRules(added, cwd));
    assert.ok(report.includes(views.details));
    assert.match(summary, /レビューの項目の抜け 1 件/);
    assert.match(summary, /未検証のモデルがある規則 2 件/);
    assert.doesNotMatch(summary, /RULE-|alpha-|#12|whyline-trials/);
    assert.match(report, /未検証のモデルがある規則（2 件）/);
    assert.match(report, /RULE-a123.*alpha-2/);
    assert.match(report, /RULE-b456.*alpha-2/);
    assert.doesNotMatch(report, /RULE-c789|alpha-0|alpha-1/);
    assert.match(report, /1 つずつ.*規則あり・なし.*リポジトリ.*3 つずつ/);
    assert.match(report, /失敗を誘う課題.*whyline-trials.*同じ課題を同じ回数/);
    assert.match(report, /規則なしで.*失敗.*tested_on.*モデル名.*追加.*起きなければ.*規則を消す PR/);
    assert.equal(report.match(/whyline-trials/g)?.length, 1);
  }
  const { details: remaining, summary } = weeklyModelRules(partial, cwd);
  assert.deepEqual(summary, ["未検証のモデルがある規則 1 件"]);
  assert.match(remaining, /未検証のモデルがある規則（1 件）/);
  assert.match(remaining, /RULE-b456.*alpha-2/);
  assert.doesNotMatch(remaining, /RULE-a123|alpha-1/);
  const final = { ...run(timing("a", 1)), commit: done };
  const report = await files(join(cwd, "done"), final, true, undefined, views, weeklyModelRules(done, cwd));
  const reference = await files(join(cwd, "reference", "history"), final, true, undefined, views);
  assert.equal(report.summary, reference.summary);
  assert.equal(report.details, reference.details);
  const multiple = save(["alpha-1", "<new-3>&|"], [], ["alpha-1"]);
  assert.match(weeklyModelRules(multiple, cwd).details, /RULE-a123.*alpha-1.*&lt;new-3&gt;&amp;&#124;/);
});

test("規則の一覧が読めないときは未集計と示し、点検の記録は残す", async (t) => {
  const cwd = temporary(t);
  const current = run(timing("a", 1));
  const history = join(cwd, "history");
  const { details: report, summary } = await files(history, current, true, undefined, weeklyModelRules(current.commit, cwd));
  assert.match(summary, /未集計.*未検証のモデルがある規則/);
  assert.match(report, /未集計.*instruction-rules\.cue/);
  assert.doesNotMatch(report, /whyline-trials/);
  assert.deepEqual(JSON.parse(readFileSync(history, "utf8")), current);
});

test("初回も全件を残し、所要時間が同じなら ID 順で上位 10 件を表示する", async (t) => {
  const dir = temporary(t);
  const history = join(dir, "weekly.jsonl");
  const tests = [..."lkjihgfedcba"].map((name) => timing(name, name === "l" ? 200 : 100));
  const current = run(...tests);
  const { details: report, summary, durations } = await files(history, current, true);
  assert.ok(summary.includes(current.commit) && summary.includes(current.startedAt));
  assert.match(summary, /全体 9000 ms（テスト 12 件）/);
  assert.doesNotMatch(summary, /same|whyline-weekly-durations/);
  assert.equal(readPrevious(durations).times.size, 12);
  assert.match(report, /全体 9000 ms（テスト 12 件）.*400 ms/);
  assert.match(report, /初回のため比較しません/);
  assert.deepEqual([...report.matchAll(/<code>(.) › same/g)].map((m) => m[1]), [..."labcdefghi"]);
  const reversed = await files(join(dir, "other", "history"), { ...current, tests: tests.reverse() }, true);
  assert.equal(report, reversed.details);
  assert.equal(summary, reversed.summary);
  const stored = JSON.parse(readFileSync(history, "utf8")) as unknown;
  assert.deepEqual(stored, { ...current, tests: [..."labcdefghijk"].map(name => timing(name, name === "l" ? 200 : 100)) });
});

test("直前の点検と共通の ID だけを比較し、倍率と増加量の両方に達したら上位 10 件の外でも載せる", async (t) => {
  const history = join(temporary(t), "weekly.jsonl");
  await recordWeekly(history, run(timing("a", 500), timing("b", 100), timing("c", 3000)), true);
  const current = run(timing("a", 1500), timing("b", 1099), timing("c", 5999),
    ...[..."defghijklm"].map((file) => timing(file, 6000)));
  const { details: report, summary } = await files(history, current, true);
  assert.match(summary, /前回の main .*全体 9000 ms（テスト 3 件）/);
  assert.match(summary, /増えたテストは 1 件/);
  assert.doesNotMatch(summary, /b ›|c ›/);
  assert.match(report, /共通の 3 件/);
  assert.match(report, /増えたテストは 1 件/);
  assert.match(report, /a › same<\/code> \| 500.0 \| 1500.0 \| \+1000.0/);
  assert.match((await files(history, { ...current, startedAt: nextStart() }, true)).details, /増えたテストは 0 件/);
  assert.equal(readFileSync(history, "utf8").trim().split("\n").length, 3);
  const different = await files(history, run(timing("new", 9000)), true);
  assert.match(different.details, /共通のテストがないため比較しません/);
  assert.match(different.summary, /共通のテストがない.*未集計/);
});

test("倍率と増加量の境界を含み、テスト名の記号や改行で表を崩さない", async (t) => {
  const history = join(temporary(t), "weekly.jsonl");
  const name = "a|b\n<c>";
  await recordWeekly(history, run(timing(name, 1000)), true);
  const { details: report, summary } = await files(history, run(timing(name, 2000)), true);
  assert.match(summary, /a&#124;b &lt;c&gt; › same/);
  assert.match(report, /増えたテストは 1 件/);
  assert.match(report, /a&#124;b &lt;c&gt; › same/);
});

test("JSONL だけで全件を引き継ぎ、同名でも別の ID や手元の古い値とは比較しない", async (t) => {
  const dir = temporary(t);
  const history = join(dir, "local.jsonl");
  const id: TestTime["id"] = ["a.test.ts", ["suite", "same -->\n<!-- whyline-weekly-durations: --!>\u2028\u2029"], 1];
  const first = run({ id, durationMs: 500 }, ...Array.from({ length: 10 }, (_, i) => timing(String(i), 3000)));
  first.checkMs = 12345;
  first.whylineCheckMs = 420.5;
  const { summary, details, durations } = await files(join(dir, "other", "history"), first, true);
  assert.doesNotMatch(summary + details, /<!--|-->/);
  const json = readFileSync(durations, "utf8");
  assert.doesNotMatch(json, /[<>\r\u2028\u2029]/);
  for (const escaped of ["\\u003c", "\\u003e", "\\u2028", "\\u2029"]) assert.ok(json.includes(escaped));
  const [header, ...rows] = json.trimEnd().split("\n").map(line => JSON.parse(line) as unknown);
  assert.deepEqual(header, {
    version: 2, ref: first.ref, commit: first.commit, startedAt: first.startedAt, checkMs: 12345, whylineCheckMs: 420.5,
  });
  assert.equal(rows.length, 11);
  assert.deepEqual(rows.at(-1), { id, durationMs: 500 });
  const copied = join(dir, "copy.jsonl");
  writeFileSync(copied, json.trimEnd().replaceAll("\n", "\r\n"));
  assert.deepEqual(readPrevious(copied), readPrevious(durations));
  await recordWeekly(history, run({ id, durationMs: 1500 }), true);
  const current = run({ id, durationMs: 1500 }, { id: ["b.test.ts", id[1], 1], durationMs: 5000 });
  const fresh = await files(join(dir, "fresh", "history"), current, true, readPrevious(copied));
  assert.match(fresh.summary, /前回の main .*全体 12345 ms（テスト 11 件）/);
  const result = await files(history, current, true, readPrevious(durations));
  assert.match(result.details, /共通の 1 件.*増えたテストは 1 件/);
  assert.match(result.details, /500\.0 \| 1500\.0 \| \+1000\.0/);
  assert.equal(result.summary, fresh.summary);
  assert.doesNotMatch(result.summary + result.details, /<!--|-->/);
  const local = await files(history, { ...current, startedAt: nextStart() }, true);
  assert.match(local.details, /共通の 2 件.*増えたテストは 0 件/);
});

test("#376 のコメントの前後に本文があっても、同じ点検の全体の時間と全テストを引き継ぐ", async (t) => {
  const dir = temporary(t);
  const file = join(dir, "previous.md");
  const commit = "a915f92772e12183d310514d1d7867e463aacd8b";
  const startedAt = "2026-12-27T23:44:25.391Z";
  const record = `<!-- whyline-weekly-durations: {"version":1,"ref":"origin/main","commit":"${commit}","startedAt":"${startedAt}","tests":[[["a",["same"],1],500],[["b",["x\\u002d-\\u003e"],2],200.5]]} -->`;
  const body = ["## テストの所要時間", "", `main \`${commit}\`（${startedAt}）`,
    "`mise run check` 全体 138521 ms（テスト 2 件）、うち `whyline check` 1928 ms", "", record, "", "<!-- end -->", ""].join("\r\n");
  writeFileSync(file, body);
  const previous = readPrevious(file);
  assert.equal(previous.whylineCheckMs, 1928);
  assert.equal(previous.times.get(JSON.stringify(["b", ["x-->"], 2])), 200.5);
  const { summary, details } = await files(join(dir, "history"), run(timing("a", 1500)), true, previous);
  assert.match(summary, /前回の main .*全体 138521 ms（テスト 2 件）/);
  assert.match(details, /共通の 1 件.*増えたテストは 1 件/);
  assert.match(details, /500\.0 \| 1500\.0 \| \+1000\.0/);
  for (const unrelated of [body.replace("テスト 2 件", "テスト 9 件"), body.replace("1928 ms", "1928 ms 以外"),
    body.replace("main `" + commit, "main `" + "b".repeat(40)), body.replace(startedAt, nextStart()),
    body + body.split(record)[0]]) {
    writeFileSync(file, unrelated);
    const partial = readPrevious(file);
    assert.equal(partial.checkMs, undefined);
    assert.equal(partial.whylineCheckMs, undefined);
  }
});

test("JSONL の途中切れ、重複、先頭行なし、無効な値を使って比較しない", async (t) => {
  const { durations: file } = await files(join(temporary(t), "history"), run(timing("a", 1)), true);
  const [first, row] = readFileSync(file, "utf8").split("\n");
  const header = JSON.parse(first) as object;
  writeFileSync(file, JSON.stringify({ ...header, checkMs: 0, whylineCheckMs: 0 }) + "\n" + row);
  const zero = readPrevious(file);
  assert.equal(zero.checkMs, 0);
  assert.equal(zero.whylineCheckMs, 0);
  for (const body of [
    `${first}\n${row}\n${row.slice(0, -1)}`, Buffer.from(`${first}\n{"id":["あ`).subarray(0, -1),
    `${first}\n${row}\n${row}`, row, first, "", `${first}\n\n${row}`,
    `${first}\n${first}\n${row}`, `${first}\n${row}\n{}`,
    ...[{ version: 1 }, { ref: "branch" }, { commit: "abc" }, { startedAt: "2026-02-30T00:00:00Z" },
      { checkMs: undefined }, { whylineCheckMs: undefined }, { checkMs: undefined, whylineCheckMs: undefined },
      { checkMs: -1 }, { whylineCheckMs: -1 }, { checkMs: "1" }, { whylineCheckMs: "1" },
      { checkMs: null }, { whylineCheckMs: null },
      { extra: 1 }].map(change => JSON.stringify({ ...header, ...change }) + "\n" + row),
    ...[{ id: ["a", [], 1] }, { id: ["a", ["same"], 0] }, { durationMs: -1 }, { durationMs: "1" },
      { extra: 1 }].map(change => first + "\n" + JSON.stringify({ ...timing("a", 1), ...change })),
  ]) {
    writeFileSync(file, body);
    assert.throws(() => readPrevious(file), /記録が不正です/);
  }
});

test("明示した前回のファイルの読取失敗・記録なし・複数・不正を区別する", (t) => {
  const dir = temporary(t);
  const file = join(dir, "previous.md");
  const pair = [["a", ["same"], 1], 1];
  const data = { version: 1, ref: "origin/main", commit: "a".repeat(40), startedAt: nextStart(), tests: [pair] };
  const line = "<!-- whyline-weekly-durations: " + JSON.stringify(data) + " -->";
  const report = "# 点検\n\n" + line;
  assert.throws(() => readPrevious(file), /読み取れません/);
  writeFileSync(file, Buffer.from([0xff]));
  assert.throws(() => readPrevious(file), /読み取れません/);
  for (const body of ["", "前回の報告書", "<!-- unrelated -->"]) {
    writeFileSync(file, body);
    assert.throws(() => readPrevious(file), /記録がありません/);
  }
  for (const body of [report + "\n" + line, line + line, report + "\n<!--  whyline-weekly-durations:"]) {
    writeFileSync(file, body);
    assert.throws(() => readPrevious(file), /複数/);
  }
  for (const body of [
    line.slice(0, -1), "引用 " + line, line + " extra", "<!-- whyline-weekly-durations: { -->",
    line.replace("{", '{"version":1,'), line.replace("same", "same -->"),
    ...[
      { version: 2 }, { ref: "branch" }, { commit: ["a".repeat(40)] }, { startedAt: "2026-02-30T00:00:00Z" },
      { tests: [] }, { tests: [pair, pair] }, { tests: [[...pair, 2]] }, { tests: [[pair[0], -1]] },
      { tests: [[pair[0], "1"]] }, { tests: [[["a", [1], 1], 1]] }, { tests: [[["a", [], 0], 1]] },
    ].map((change) => "<!-- whyline-weekly-durations: " + JSON.stringify({ ...data, ...change }) + " -->"),
  ]) {
    writeFileSync(file, body);
    assert.throws(() => readPrevious(file), /不正/);
  }
});

test("1,000 件でも 5,000 件でも要約には増加量の上位 5 件だけを載せ、詳細と記録に全件を残す", async (t) => {
  async function compare(count: number) {
    const history = join(temporary(t), "whyline-weekly.jsonl");
    const rows = Array.from({ length: count }, (_, i) => timing("case-" + i, i === 5 ? 4000 : 1000));
    const before = await files(history, { ...run(...rows), startedAt: "2026-12-20T00:00:00Z" }, true);
    // case-5 は今回いちばん長いが、増加量は 6 位。
    const tests = rows.map(({ id }, i) => ({ id, durationMs: i < 5 ? 6000 + i : i === 5 ? 8000 : 2000 }));
    const current = { ...run(...tests), startedAt: "2026-12-27T00:00:00Z" };
    const result = await files(history, current, true, readPrevious(before.durations));
    assert.ok(result.summary.includes(`増えたテストは ${count} 件`));
    assert.deepEqual([...result.summary.matchAll(/case-(\d+)/g)].map(m => m[1]), ["4", "3", "2", "1", "0"]);
    assert.equal(result.details.match(/\| \+\d+\.0 \|/g)?.length, count);
    assert.match(result.details, /case-5 › same.*4000\.0.*8000\.0/);
    assert.equal(readPrevious(result.durations).times.size, count);
    return result.summary;
  }
  const small = await compare(1000);
  const large = await compare(5000);
  assert.equal(large.length, small.length);
  assert.equal(large.replaceAll("5000 件", "1000 件"), small);
});

test("検査失敗、計測値の欠落、履歴の破損を初回や正常な点検として扱わない", async (t) => {
  const history = join(temporary(t), "weekly.jsonl");
  const valid = run(timing("a", 1000));
  const saved = await files(history, valid, true);
  const prior = readFileSync(history, "utf8");
  const original = readFileSync(saved.durations, "utf8");
  await assert.rejects(recordWeekly(history, { ...valid, tests: [timing("b", 1200)] }, true));
  assert.equal(readFileSync(saved.durations, "utf8"), original);
  const failed = await files(history, run(timing("a", 5000)), false);
  assert.match(failed.summary, /^検査に失敗.*durations\.jsonl.*保存しません/);
  assert.doesNotMatch(failed.summary, /気をつける点はありません/);
  assert.equal(existsSync(failed.durations), false);
  assert.match(failed.details, /共通の 1 件.*増えたテストは 1 件/);
  await assert.rejects(recordWeekly(history, { ...valid, checkMs: NaN }, true), /記録が不正/);
  await assert.rejects(recordWeekly(history, { ...valid, whylineCheckMs: -1 }, true), /記録が不正/);
  await assert.rejects(recordWeekly(history, run(), true));
  await assert.rejects(recordWeekly(history, run(timing("a", NaN)), true));
  await assert.rejects(recordWeekly(history, run(timing("a", 1), timing("a", 2)), true));
  assert.equal(readFileSync(history, "utf8"), prior);
  for (const bad of ["{", JSON.stringify({ ...valid, ref: "feature" })]) {
    writeFileSync(history, bad);
    await assert.rejects(recordWeekly(history, { ...valid, startedAt: nextStart() }, true));
    assert.equal(readFileSync(history, "utf8"), bad);
  }
});

test("別の作業ツリーからも共通の Git ディレクトリに保存し、要約だけを出力して検査の終了コードを保つ", async (t) => {
  const { cwd, history, write, save, git } = sourceRepo(t);
  write("src/a.ts", 1);
  const current = save();
  const worktree = join(cwd, "other");
  git("worktree", "add", "-q", "--detach", worktree);
  const cli = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "audit-weekly.ts"), ...args], {
    cwd: worktree, encoding: "utf8", env: { PATH: cwd + ":" + process.env.PATH, NODE_COMPILE_CACHE: join(cwd, "cache") },
  });
  const mise = join(cwd, "mise");
  writeFileSync(mise, "#!/bin/sh\necho 'check failed'\nexit 7\n", { mode: 0o700 });
  const review = { state: "COMMENTED", user: { login: repo.split("/")[0] } };
  const reviews = [
    { ...review, id: 1, body: "検査の担当のレビュー\n## 観点ごと\nなし\n## 観点の外\nなし" },
    { ...review, id: 2, body: "検査の担当のレビュー\n## 観点の外\nなし" },
  ];
  writeFileSync(join(cwd, "gh"), `#!/bin/sh
set -eu
${readGetPath}
echo "$path" >> calls
case "$path" in
  */issues\\?labels=* | */issues\\?state=all*) echo '[]' ;;
  */git/trees/*) echo '{"tree":[],"truncated":false}' ;;
  */pulls\\?*) echo '[{"number":3,"merged_at":"2026-12-20T00:00:00Z"}]' ;;
  */pulls/3/reviews\\?*) printf '%s\\n' '${JSON.stringify(reviews)}' ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
  const result = cli();
  assert.equal(result.status, 7, result.stderr);
  assert.match(result.stdout, /^検査に失敗.*durations\.jsonl/);
  assert.match(result.stderr, /check failed/);
  const root = join(dirname(history), "whyline-weekly");
  const [date] = readdirSync(root);
  const dir = join(root, date);
  assert.deepEqual(readdirSync(dir).sort(), ["details.md", "summary.md"]);
  assert.equal(readFileSync(join(dir, "summary.md"), "utf8"), result.stdout);
  assert.match(readFileSync(join(dir, "details.md"), "utf8"), /準備が完了していません/);
  for (const name of ["summary.md", "details.md"]) assert.ok(result.stderr.includes(join(dir, name)));
  assert.doesNotMatch(result.stderr, /durations\.jsonl/);
  assert.equal(existsSync(history), false);

  const previous = await files(history, current, true);
  writeFileSync(mise, `#!/bin/sh
set -eu
case "$*" in *edit-hook:time) echo '{"value":2100,"limit":1800,"whenExceeded":"速くする"}'; exit ;; esac
echo 'check passed'
test -L "$TMPDIR"
touch "$TMPDIR/writable"
echo '${current.commit}' > "$WHYLINE_WEEKLY_DIR/commit"
echo 1 > "$WHYLINE_WEEKLY_DIR/whyline-ms"
echo '${JSON.stringify([timing("a", 1500)])}' > "$WHYLINE_WEEKLY_DIR/tests.jsonl"
`);
  const ok = cli("--previous", previous.durations);
  assert.equal(ok.status, 0, ok.stderr);
  const [, latest] = readFileSync(history, "utf8").trimEnd().split("\n");
  const next = join(root, (JSON.parse(latest) as { startedAt: string }).startedAt);
  for (const name of ["summary.md", "details.md", "durations.jsonl"]) assert.ok(ok.stderr.includes(join(next, name)));
  assert.equal(readPrevious(join(next, "durations.jsonl")).times.size, 1);
  assert.equal(readFileSync(join(next, "summary.md"), "utf8"), ok.stdout);
  assert.match(ok.stdout, /増えたテストは 1 件/);
  assert.match(ok.stdout, /レビューの項目の抜け 1 件/);
  assert.match(ok.stdout, /フックが答えるまでの時間は 2100 ms/);
  const details = readFileSync(join(next, "details.md"), "utf8");
  assert.match(details, /共通の 1 件/);
  assert.match(details, /項目の抜け 1 件（#3）/);
  assert.doesNotMatch(ok.stdout + ok.stderr + details, /\bgh (?:issue|pr|api)\b|Artifacts|Issue に/);
  const calls = readFileSync(join(worktree, "calls"), "utf8").trimEnd().split("\n");
  assert.equal(calls.length, 5);
});

test("node --test と whyline test の出力を保ち、ファイル・親・出現順で同名テストを区別する", (t) => {
  const cwd = temporary(t);
  symlinkSync(join(import.meta.dirname, "../../../src"), join(cwd, "src"), "dir");
  mkdirSync(join(cwd, "ledger"));
  writeFileSync(join(cwd, "ledger/product.cue"), 'package ledger\nnodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}\n');
  mkdirSync(join(cwd, "acceptance"));
  writeFileSync(join(cwd, "common.ts"), `import { test } from "node:test";
test("same", () => {});`);
  writeFileSync(join(cwd, "one.test.ts"), 'import "./common.ts";');
  writeFileSync(join(cwd, "acceptance/two.test.ts"), `import { test, describe } from "node:test";
import "../common.ts";
describe("suite", () => {
  test("same", () => {});
  test("same", () => {});
});`);
  const env: NodeJS.ProcessEnv = weeklyEnv(cwd);
  delete env.NODE_TEST_CONTEXT;
  const node = (...args: string[]) => spawnSync(process.execPath, args, { cwd, env, encoding: "utf8" });
  for (const display of [[], ["--test-reporter=spec", "--test-reporter-destination=stdout"]]) {
    const direct = node("--test", ...display, "one.test.ts");
    assert.equal(direct.status, 0, direct.stderr + direct.stdout);
    assert.equal(direct.stdout.match(/same/g)?.length, 1, `表示の指定：${display.join(" ") || "なし"}`);
  }
  const accepted = node("src/main.ts", "test");
  assert.equal(accepted.status, 0, accepted.stderr + accepted.stdout);
  assert.equal((JSON.parse(accepted.stdout) as { violations: number }).violations, 0);
  const results = readFileSync(join(cwd, "tests.jsonl"), "utf8").trim().split("\n").flatMap((line) => JSON.parse(line) as TestTime[]);
  assert.deepEqual(results.map(({ id }) => id), [
    ["one.test.ts", ["same"], 1],
    ["one.test.ts", ["same"], 1],
    ["acceptance/two.test.ts", ["same"], 1],
    ["acceptance/two.test.ts", ["suite", "same"], 1],
    ["acceptance/two.test.ts", ["suite", "same"], 2],
  ]);
  assert.ok(results.every(({ durationMs }) => Number.isFinite(durationMs) && durationMs >= 0));
  writeFileSync(join(cwd, "acceptance/two.test.ts"), `import { test } from "node:test";
test("broken", () => { throw new Error("fixture failed"); });`);
  const broken = node("src/main.ts", "test");
  assert.equal(broken.status, 1, broken.stderr + broken.stdout);
  assert.match(broken.stdout, /"verdict":"violation".*fixture failed/);
});
