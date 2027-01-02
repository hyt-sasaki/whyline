// SPEC-j6pf：同じファイルの実装待ちのテストが同じ理由で失敗したら、1 行にまとめる。
// 防ぐ失敗：アプリがまだない段階では、どのテストも同じ理由で落ち、何十行も並んで読めない。
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, TESTED, ledger, makeRepo, pendingMarker, req, runTests, violations } from "../test-support/run.ts";

const MANY = "REQ-0003";
const TWO = "REQ-0004";
const IMPLEMENTED = "REQ-0005";
const notFound = "src/main.ts が\nない";
const other = "別の理由";
/** 初めの 200 字が同じで、そのあとの end だけが違う理由。 */
const long = (end: string) => "長い理由".repeat(50) + end;
const fails = (tests: Record<string, string>) => ['import { test } from "node:test";', ...Object.entries(tests).map(([name, reason]) =>
  `test(${JSON.stringify(name)}, () => { throw new Error(${JSON.stringify(reason)}); });`), ""].join("\n");

test("同じファイルで同じ理由の実装待ちは、件数、先に出た 3 件の名前、理由を 1 行に書き、ほかはまとめない", () => {
  // GIVEN: 実装待ちのファイルが 2 つと、実装待ちでないファイルが 1 つある
  const run = runTests(makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, TESTED, req(TWO, 'verify: "test"'), req(IMPLEMENTED, 'verify: "test"')),
    [`ledger/pending/${MANY}.cue`]: pendingMarker(MANY),
    [`ledger/pending/${TWO}.cue`]: pendingMarker(TWO),
    [`acceptance/${MANY}.a.test.ts`]: fails({ 一番目: notFound, 違う理由: other, 二番目: notFound, 三番目: notFound, 四番目: notFound }),
    [`acceptance/${TWO}.b.test.ts`]: fails({ 五番目: long("い"), 六番目: long("ろ"), 七番目: notFound }),
    [`acceptance/${IMPLEMENTED}.c.test.ts`]: fails({ 八番目: notFound, 九番目: notFound }),
  }));
  const rows = violations(run);
  const named = (message: string) => message.match(/[一二三四五六七八九]番目|違う理由/g)?.join("、");
  /** 1 行ごとに、書いてあるテストの名前。行の順番は決めていない。 */
  const rowsOf = (id: string) => new Set(rows.filter((row) => row.id === id).map(({ message }) => named(message)));

  // THEN: 理由ごとに 1 行になり、名前は先に出た 3 件まで書く
  assert.deepEqual(rowsOf(MANY), new Set(["一番目、二番目、三番目", "違う理由"]));
  const merged = rows.find(({ message }) => message.includes("一番目"))?.message ?? "";
  assert.match(merged, /4 件/);
  assert.ok(merged.includes("src/main.ts が ない"), merged);
  // THEN: 200 字で切ったあとの理由で比べ、ほかのファイルとはまとめない
  assert.deepEqual(rowsOf(TWO), new Set(["五番目、六番目", "七番目"]));
  // THEN: 違反の行は、理由が同じでも 1 件ずつ出す
  assert.deepEqual(rowsOf(IMPLEMENTED), new Set(["八番目", "九番目"]));
  // THEN: まとめた行は pending に 1 件と数え、tests はテストを 1 件ずつ数える
  assert.deepEqual(JSON.parse(run.lines.at(-1) ?? "{}") as object, { tests: 10, violations: 2, pending: 4 });
});
