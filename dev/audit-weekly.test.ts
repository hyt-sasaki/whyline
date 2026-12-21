import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { recordWeekly, type WeeklyRun } from "./audit-weekly.ts";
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

test("検査失敗、計測値の欠落、履歴の破損を初回や正常な点検として扱わない", (t) => {
  const history = join(temporary(t), "weekly.jsonl");
  const valid = run(timing("a", 1000));
  recordWeekly(history, valid, true);
  const prior = readFileSync(history, "utf8");
  assert.match(recordWeekly(history, run(timing("a", 5000)), false), /保存しません/);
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
