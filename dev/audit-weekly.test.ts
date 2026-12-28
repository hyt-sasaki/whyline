import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { deflateSync, inflateSync } from "node:zlib";
import { readPrevious, recordWeekly, weeklyModelRules, type WeeklyRun } from "./audit-weekly.ts";
import { weeklyEnv, type TestTime } from "./weekly-reporter.ts";

function temporary(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "whyline-weekly-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(...tests: TestTime[]): WeeklyRun {
  return {
    version: 1, ref: "origin/main", commit: "a".repeat(40), startedAt: "2026-12-20T00:00:00Z",
    checkMs: 9000, whylineCheckMs: 400, tests,
  };
}

function timing(file: string, durationMs: number): TestTime {
  return { id: [file, ["same"], 1], durationMs };
}

function manyTests(count: number): TestTime[] {
  // main 2fb83c7 の平均はファイル名 31 字、テスト名 52 字。連番だけの名前は圧縮しやす過ぎる。
  return Array.from({ length: count }, (_, i) => {
    const key = createHash("sha256").update(String(i)).digest("base64").slice(0, 38);
    return {
      id: [`dev/audit-weekly-set-${i % 100}.test.ts`, [`入力 ${key} を別の記録と区別する`], 1],
      durationMs: (i * 104_729 % 50_000_000) / 1_000_000,
    };
  });
}

function sourceRepo(t: TestContext) {
  const cwd = temporary(t);
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-q", "-b", "main");
  const history = join(cwd, ".git", "whyline-weekly.jsonl");
  const file = join(cwd, "previous.md");
  function write(path: string, lines: number | string) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), typeof lines === "string" ? lines : "/* comment\n * only */\n\n" + "void 0; // code\n".repeat(lines));
  }
  function save() {
    git("add", "src");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "source");
    return { ...run(timing("a", 1)), commit: git("rev-parse", "HEAD") };
  }
  return { cwd, history, file, write, save };
}

test("前回の報告の commit から場所別に数え直し、2 割を超えた場所だけに対応を求める", (t) => {
  const { cwd, history, file, write, save } = sourceRepo(t);
  write("src/kernel/core.ts", 100);
  write("src/external/io.ts", 100);
  write("src/empty/file.ts", 0);
  write("src/old/deleted.ts", 40);
  const first = save();
  const initial = recordWeekly(history, first, true);
  assert.match(initial, /src\/kernel\/.*100.*—/);
  assert.doesNotMatch(initial, /理由か、分ける案を書く|上位 3 件/);
  // The visible numbers are not a baseline. The previous report takes precedence over newer local history.
  writeFileSync(file, initial.replaceAll(" 100 ", " 500 "));
  write("src/kernel/core.ts", 120);
  write("src/external/io.ts", 121);
  write("src/empty/file.ts", 3);
  write("src/new/sub/a|b.ts", 30);
  rmSync(join(cwd, "src/old/deleted.ts"));
  const current = save();
  write("src/kernel/core.ts", 999);
  const local = recordWeekly(history, current, true);
  const report = recordWeekly(history, current, true, readPrevious(file));
  assert.equal(report, local);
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
  assert.deepEqual(readFileSync(history, "utf8").trim().split("\n").map(line => JSON.parse(line)), [first, current, current]);
  writeFileSync(file, report);
  assert.equal(readPrevious(file).commit, current.commit);
});

test("前回と同じ行数、前回の commit 不明、今回の未集計を区別する", (t) => {
  const { history, file, write, save } = sourceRepo(t);
  write("src/external/io.ts", 121);
  const current = save();
  writeFileSync(file, recordWeekly(history, current, true));
  const same = recordWeekly(history, current, true);
  assert.match(same, /行数が変わったファイルはありません/);
  assert.doesNotMatch(same, /理由か、分ける案を書く/);
  const unknown = recordWeekly(history, current, true, { ...readPrevious(file), commit: "f".repeat(40) });
  assert.match(unknown, /前回の commit .*差は不明/);
  assert.match(unknown, /src\/external\/.*121.*—/);
  assert.doesNotMatch(unknown, /理由か、分ける案を書く|上位 3 件/);
  const missing = recordWeekly(history, { ...current, commit: "f".repeat(40) }, true);
  assert.match(missing, /未集計です。今回の commit/);
  assert.doesNotMatch(missing, /src\/external\/|理由か、分ける案を書く|上位 3 件/);
  assert.match(missing, /whyline-weekly-durations/);
});

test("過去のツールは実行せずにその版の分類を読み、増減の幅が同じならパス順で示す", (t) => {
  const { history, write, save } = sourceRepo(t);
  const tool = "src/tools/extra.ts";
  write(tool, 'export const meta = { category: "guard" };\nthrow new Error("do not run");');
  write("src/b.ts", 2);
  write("src/a.ts", 1);
  recordWeekly(history, save(), true);
  write(tool, 'export const meta = { category: "query" };\nthrow new Error("do not run");');
  write("src/b.ts", 1);
  write("src/a.ts", 2);
  const report = recordWeekly(history, save(), true);
  assert.match(report, /<code>L1<\/code>.* 0 .* -2/);
  assert.match(report, /src\/tools\/.* 2 .* \+2/);
  assert.match(report, /src\/a\.ts<\/code>　\+1 行\n- <code>src\/b\.ts<\/code>　-1 行/);
  assert.doesNotMatch(report, /extra\.ts|理由か、分ける案を書く/);
});

test("点検した版で未検証のモデルを規則ごとに毎週示し、すべて確かめたら手順も見出しも出さない", (t) => {
  const cwd = temporary(t);
  const config = "config/instruction-rules.cue";
  const schema = readFileSync(join(import.meta.dirname, "..", config), "utf8").split("\nmodels:", 1)[0];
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
  const views = "## 観点の見直し\n\n欄の抜け 1 件（#12）";
  const history = join(cwd, "history");
  for (const commit of [before, done]) assert.equal(weeklyModelRules(commit, cwd), "");
  for (const startedAt of ["2026-12-20T00:00:00Z", "2026-12-27T00:00:00Z"]) {
    const current = { ...run(timing("a", 1)), commit: added, startedAt };
    const report = recordWeekly(history, current, true, undefined, views, weeklyModelRules(added, cwd));
    assert.ok(report.includes(views));
    assert.match(report, /未検証のモデルがある規則（2 件）/);
    assert.match(report, /RULE-a123.*alpha-2/);
    assert.match(report, /RULE-b456.*alpha-2/);
    assert.doesNotMatch(report, /RULE-c789|alpha-0|alpha-1/);
    assert.match(report, /1 つずつ.*規則あり・なし.*リポジトリ.*3 つずつ/);
    assert.match(report, /失敗を誘う課題.*whyline-trials.*同じ課題を同じ回数/);
    assert.match(report, /規則なしで.*失敗.*tested_on.*モデル名.*追加.*起きなければ.*規則を消す PR/);
    assert.equal(report.match(/whyline-trials/g)?.length, 1);
  }
  const remaining = weeklyModelRules(partial, cwd);
  assert.match(remaining, /未検証のモデルがある規則（1 件）/);
  assert.match(remaining, /RULE-b456.*alpha-2/);
  assert.doesNotMatch(remaining, /RULE-a123|alpha-1/);
  const final = { ...run(timing("a", 1)), commit: done };
  assert.equal(recordWeekly(join(cwd, "done"), final, true, undefined, views, weeklyModelRules(done, cwd)),
    recordWeekly(join(cwd, "reference"), final, true, undefined, views));
  const multiple = save(["alpha-1", "<new-3>&|"], [], ["alpha-1"]);
  assert.match(weeklyModelRules(multiple, cwd), /RULE-a123.*alpha-1.*&lt;new-3&gt;&amp;&#124;/);
});

test("規則の一覧が読めないときは未集計と示し、点検の記録は残す", (t) => {
  const cwd = temporary(t);
  const current = run(timing("a", 1));
  const history = join(cwd, "history");
  const report = recordWeekly(history, current, true, undefined, "", weeklyModelRules(current.commit, cwd));
  assert.match(report, /未集計.*instruction-rules\.cue/);
  assert.doesNotMatch(report, /whyline-trials/);
  assert.deepEqual(JSON.parse(readFileSync(history, "utf8")), current);
});

test("初回も全件を残し、所要時間が同じなら ID 順で上位 10 件を表示する", (t) => {
  const dir = temporary(t);
  const history = join(dir, "weekly.jsonl");
  const tests = [..."lkjihgfedcba"].map((name) => timing(name, name === "l" ? 200 : 100));
  const report = recordWeekly(history, run(...tests), true);
  assert.match(report, /全体 9000 ms（テスト 12 件）.*400 ms/);
  assert.match(report, /初回のため比較しません/);
  assert.deepEqual([...report.matchAll(/<code>(.) › same/g)].map((m) => m[1]), [..."labcdefghi"]);
  assert.equal(report, recordWeekly(join(dir, "other"), run(...tests.reverse()), true));
  const stored = JSON.parse(readFileSync(history, "utf8"));
  assert.deepEqual(stored, run(...[..."labcdefghijk"].map((name) => timing(name, name === "l" ? 200 : 100))));
});

test("直前の点検と共通の ID だけを比較し、倍率と増加量の両方に達したら上位 10 件の外でも載せる", (t) => {
  const history = join(temporary(t), "weekly.jsonl");
  recordWeekly(history, run(timing("a", 500), timing("b", 100), timing("c", 3000)), true);
  const current = run(timing("a", 1500), timing("b", 1099), timing("c", 5999),
    ...[..."defghijklm"].map((file) => timing(file, 6000)));
  const report = recordWeekly(history, current, true);
  assert.match(report, /共通の 3 件/);
  assert.match(report, /増えたテストは 1 件/);
  assert.match(report, /a › same<\/code> \| 500.0 \| 1500.0 \| \+1000.0/);
  assert.match(recordWeekly(history, current, true), /増えたテストは 0 件/);
  assert.equal(readFileSync(history, "utf8").trim().split("\n").length, 3);
  assert.match(recordWeekly(history, run(timing("new", 9000)), true), /共通のテストがないため比較しません/);
});

test("倍率と増加量の境界を含み、テスト名の記号や改行で表を崩さない", (t) => {
  const history = join(temporary(t), "weekly.jsonl");
  const name = "a|b\n<c>";
  recordWeekly(history, run(timing(name, 1000)), true);
  const report = recordWeekly(history, run(timing(name, 2000)), true);
  assert.match(report, /増えたテストは 1 件/);
  assert.match(report, /a&#124;b &lt;c&gt; › same/);
});

test("報告書だけで全件を引き継ぎ、同名でも別の ID や手元の古い値とは比較しない", (t) => {
  const dir = temporary(t);
  const file = join(dir, "previous.md");
  const history = join(dir, "local.jsonl");
  const id: TestTime["id"] = ["a.test.ts", ["suite", "same -->\n<!-- whyline-weekly-durations: --!>\u2028\u2029"], 1];
  const first = run({ id, durationMs: 500 }, ...Array.from({ length: 10 }, (_, i) => timing(String(i), 3000)));
  const report = recordWeekly(join(dir, "other.jsonl"), first, true);
  const line = report.split("\n").at(-1)!;
  const encoded = /^<!-- whyline-weekly-durations: zlib:([A-Za-z0-9+/]+=*) -->$/.exec(line)![1];
  assert.doesNotMatch(encoded, /--|[<>\r\n\u2028\u2029]/);
  const data = JSON.parse(inflateSync(Buffer.from(encoded, "base64")).toString("utf8"));
  assert.deepEqual(Object.keys(data), ["version", "ref", "commit", "startedAt", "tests"]);
  assert.equal(data.tests.length, 11);
  assert.deepEqual(data.tests.at(-1), [id, 500]);
  writeFileSync(file, "# 点検\r\n" + report.replaceAll("\n", "\r\n") + "\r\n<!-- end -->\r\n");
  recordWeekly(history, run({ id, durationMs: 1500 }), true);
  const current = run({ id, durationMs: 1500 }, { id: ["b.test.ts", id[1], 1], durationMs: 5000 });
  const result = recordWeekly(history, current, true, readPrevious(file));
  assert.match(result, /共通の 1 件.*増えたテストは 1 件/);
  assert.match(result, /500\.0 \| 1500\.0 \| \+1000\.0/);
  assert.equal(result.match(/<!--/g)?.length, 1);
  assert.equal(result.match(/-->/g)?.length, 1);
  assert.match(recordWeekly(history, current, true), /共通の 2 件.*増えたテストは 0 件/);
});

test("旧形式の報告書の JSON からも全件を読み、テスト名の記号を復元して比較する", (t) => {
  const dir = temporary(t);
  const file = join(dir, "previous.md");
  const { commit, startedAt } = run();
  const id: TestTime["id"] = ["dev/a.test.ts", ["suite", "a --> b"], 2];
  const json = JSON.stringify({ version: 1, ref: "origin/main", commit, startedAt, tests: [[id, 500], [timing("b", 1).id, 1]] })
    .replace("-->", "\\u002d-\\u003e");
  writeFileSync(file, `## テストの所要時間\n\n<!-- whyline-weekly-durations: ${json} -->\n\n---\n`);
  const before = readPrevious(file);
  assert.equal(before.commit, commit);
  assert.equal(before.startedAt, startedAt);
  assert.equal(before.times.size, 2);
  const report = recordWeekly(join(dir, "history"), run({ id, durationMs: 1500 }), true, before);
  assert.match(report, /共通の 1 件.*増えたテストは 1 件/);
  assert.match(report, /a --&gt; b \(2\).*500\.0 \| 1500\.0 \| \+1000\.0/);
});

test("明示した前回のファイルの読取失敗・記録なし・複数・不正を区別する", (t) => {
  const dir = temporary(t);
  const file = join(dir, "previous.md");
  const report = recordWeekly(join(dir, "history"), run(timing("a", 1)), true);
  const line = report.split("\n").at(-1)!;
  const pair = [["a", ["same"], 1], 1];
  const data = { version: 1, ref: "origin/main", commit: "a".repeat(40), startedAt: run().startedAt, tests: [pair] };
  const json = JSON.stringify(data);
  const legacy = `<!-- whyline-weekly-durations: ${json} -->`;
  assert.throws(() => readPrevious(file), /読み取れません/);
  writeFileSync(file, Buffer.from([0xff]));
  assert.throws(() => readPrevious(file), /読み取れません/);
  for (const body of ["", "前回の報告書", "<!-- unrelated -->"]) {
    writeFileSync(file, body);
    assert.throws(() => readPrevious(file), /記録がありません/);
  }
  for (const body of [report + "\n" + line, line + line, report + "\n<!--  whyline-weekly-durations:",
    legacy + "\n" + line, line + "\n" + legacy, legacy + "\n" + legacy, legacy + "\n<!-- whyline-weekly-durations: zlib:"]) {
    writeFileSync(file, body);
    assert.throws(() => readPrevious(file), /複数/);
  }
  const packed = (bytes: Buffer) => `<!-- whyline-weekly-durations: zlib:${bytes.toString("base64")} -->`;
  const bytes = deflateSync(json, { level: 0 });
  writeFileSync(file, packed(bytes));
  assert.equal(readPrevious(file).times.size, 1);
  const corrupt = Buffer.from(bytes);
  corrupt[corrupt.length - 1] ^= 1;
  for (const body of [
    line.slice(0, -1), "引用 " + line, line + " extra", "<!-- whyline-weekly-durations: { -->",
    legacy.replace("{", '{"version":1,'), legacy.replace("same", "same -->"),
    line.replace("zlib:", "zlib:!"), line.replace("zlib:", "zlib: "), line.replace("zlib:", "gzip:"),
    line.replace(" -->", "= -->"), packed(corrupt), packed(bytes.subarray(0, -1)), packed(Buffer.concat([bytes, bytes])),
    packed(Buffer.concat([bytes, Buffer.of(0)])), packed(Buffer.from(json)), packed(deflateSync("{")),
    packed(deflateSync(Buffer.from(json.replace("same", "\xff"), "latin1"))),
    packed(deflateSync(json.replace("{", '{"version":1,'))), packed(deflateSync(json.replace("same", "same -->"))),
    ...[
      { extra: 1 }, { version: 2 }, { ref: "branch" }, { commit: ["a".repeat(40)] }, { startedAt: "2026-02-30T00:00:00Z" },
      { tests: [] }, { tests: [pair, pair] }, { tests: [[...pair, 2]] }, { tests: [[pair[0], -1]] },
      { tests: [[pair[0], "1"]] }, { tests: [[["a", [1], 1], 1]] }, { tests: [[["a", [], 0], 1]] },
    ].flatMap((change) => {
      const invalid = JSON.stringify({ ...data, ...change });
      return [`<!-- whyline-weekly-durations: ${invalid} -->`, packed(deflateSync(invalid))];
    }),
  ]) {
    writeFileSync(file, body);
    assert.throws(() => readPrevious(file), /不正/);
  }
});

test("実際の名前に近い長さの 1,000 件を 65,536 字以内に収め、全件の ID と所要時間を引き継ぐ", (t) => {
  const dir = temporary(t);
  const tests = manyTests(1000);
  const history = join(dir, "history");
  const file = join(dir, "previous.md");
  assert.ok(JSON.stringify(tests.map(({ id, durationMs }) => [id, durationMs])).length > 65_536);
  const report = recordWeekly(history, run(...tests), true);
  assert.ok(report.length + 1 <= 65_536);
  writeFileSync(file, report);
  const previous = readPrevious(file);
  assert.deepEqual(previous.times, new Map(tests.map(({ id, durationMs }) => [JSON.stringify(id), durationMs])));
  assert.match(recordWeekly(join(dir, "other"), run(...tests), true, previous), /共通の 1000 件.*増えたテストは 0 件/);
  assert.deepEqual(JSON.parse(readFileSync(history, "utf8")), run(...tests.toSorted((a, b) => b.durationMs - a.durationMs)));
});

test("末尾の改行を含めて 65,536 字なら保存し、1 字超えたら記録だけを外して履歴を保つ", (t) => {
  const dir = temporary(t);
  const history = join(dir, "history");
  const current = run(timing("a", 1));
  const file = join(dir, "previous.md");
  writeFileSync(file, recordWeekly(join(dir, "previous"), current, true));
  const before = readPrevious(file);
  const sample = (path: string, size: number) => recordWeekly(path, current, true, before, "あ".repeat(size));
  const size = 65_536 - sample(join(dir, "probe"), 1).length;
  const record = sample(history, size);
  assert.equal(record.length + 1, 65_536);
  const saved = readFileSync(history, "utf8");
  const body = record.split("\n\n<!--")[0];
  const warned = sample(history, size + 1);
  assert.match(warned, /^警告：.*保存できませんでした.*テスト名を短く/);
  assert.ok(warned.length + 1 <= 65_536);
  assert.equal(warned.slice(warned.indexOf("\n\n") + 2), body + "あ");
  const limit = size + 65_536 - body.length - 1;
  assert.equal(sample(history, limit).length + 1, 65_536);
  assert.throws(() => sample(history, limit + 1), /本文.*65,536/);
  assert.equal(readFileSync(history, "utf8"), saved);
});

test("圧縮した記録だけで上限を超えるときも、警告と本文を出して終了 1 にし、前回分を残す", (t) => {
  const { cwd, history, file, write, save } = sourceRepo(t);
  write("src/main.ts", 1);
  writeFileSync(file, recordWeekly(history, save(), true));
  const prior = readFileSync(history, "utf8");
  // 検査の計測結果だけを用意し、報告と終了コードはコマンドから確認する。
  const tests = manyTests(2000).sort((a, b) => b.durationMs - a.durationMs);
  const pairs = tests.map(({ id, durationMs }) => [id, durationMs]);
  assert.ok(deflateSync(JSON.stringify(pairs), { level: 9 }).toString("base64").length > 65_536);
  writeFileSync(join(cwd, "tests.jsonl"), JSON.stringify(tests));
  writeFileSync(join(cwd, "mise"), `#!/bin/sh
set -eu
git rev-parse HEAD > "$WHYLINE_WEEKLY_DIR/commit"
echo 400 > "$WHYLINE_WEEKLY_DIR/whyline-ms"
cp tests.jsonl "$WHYLINE_WEEKLY_DIR/tests.jsonl"
`, { mode: 0o700 });
  writeFileSync(join(cwd, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  const audit = () => spawnSync(process.execPath, [join(import.meta.dirname, "audit-weekly.ts"), "--previous", file], {
    cwd, encoding: "utf8", env: { PATH: cwd + ":" + process.env.PATH },
  });
  const { status, stdout, stderr } = audit();
  assert.equal(status, 1, stderr);
  assert.match(stdout, /^警告：.*大きすぎて.*保存できませんでした.*テスト名を短く/);
  assert.match(stdout, /## テストの所要時間[\s\S]*テスト 2000 件/);
  assert.match(stdout, /## 製品のコードの行数[\s\S]*行数が変わったファイルはありません/);
  assert.match(stdout, /## 観点の見直し[\s\S]*## 未検証のモデルがある規則/);
  assert.doesNotMatch(stdout, /whyline-weekly-durations/);
  assert.ok(stdout.length <= 65_536);
  // 本文が収まっても警告が入らない場合は、本文を削らず警告を標準エラーに出す。
  const body = stdout.slice(stdout.indexOf("## テストの所要時間"));
  tests[0].id[1][0] += "あ".repeat(65_536 - body.length - 30);
  writeFileSync(join(cwd, "tests.jsonl"), JSON.stringify(tests));
  const full = audit();
  assert.equal(full.status, 1);
  assert.match(full.stderr, /^警告：.*テスト名を短く/);
  assert.match(full.stdout, /^## テストの所要時間[\s\S]*## 未検証のモデルがある規則/);
  assert.ok(full.stdout.length <= 65_536);
  assert.doesNotMatch(full.stdout, /whyline-weekly-durations/);
  writeFileSync(file, stdout);
  const next = audit();
  assert.equal(next.status, 1);
  assert.match(next.stderr, /記録がありません/);
  assert.equal(next.stdout, "");
  assert.equal(readFileSync(history, "utf8"), prior);
});

test("検査失敗、計測値の欠落、履歴の破損を初回や正常な点検として扱わない", (t) => {
  const history = join(temporary(t), "weekly.jsonl");
  const valid = run(timing("a", 1000));
  recordWeekly(history, valid, true);
  const prior = readFileSync(history, "utf8");
  const failed = recordWeekly(history, run(timing("a", 5000)), false);
  assert.match(failed, /保存しません/);
  assert.doesNotMatch(failed, /whyline-weekly-durations/);
  assert.throws(() => recordWeekly(history, run(), true));
  assert.throws(() => recordWeekly(history, run(timing("a", NaN)), true));
  assert.throws(() => recordWeekly(history, run(timing("a", 1), timing("a", 2)), true));
  assert.equal(readFileSync(history, "utf8"), prior);
  for (const bad of ["{", JSON.stringify({ ...valid, ref: "feature" })]) {
    writeFileSync(history, bad);
    assert.throws(() => recordWeekly(history, valid, true));
    assert.equal(readFileSync(history, "utf8"), bad);
  }
});

test("node --test と whyline test の出力を保ち、ファイル・親・出現順で同名テストを区別する", (t) => {
  const cwd = temporary(t);
  symlinkSync(join(import.meta.dirname, "../src"), join(cwd, "src"), "dir");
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
  const direct = node("--test", "one.test.ts");
  assert.equal(direct.status, 0, direct.stderr + direct.stdout);
  assert.match(direct.stdout, /same/);
  const accepted = node("src/main.ts", "test");
  assert.equal(accepted.status, 0, accepted.stderr + accepted.stdout);
  assert.deepEqual(JSON.parse(accepted.stdout), { rules: 0, violations: 0 });
  const results: TestTime[] = readFileSync(join(cwd, "tests.jsonl"), "utf8").trim().split("\n").flatMap((line) => JSON.parse(line));
  assert.deepEqual(results.map(({ id }) => id), [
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
