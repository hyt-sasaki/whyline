// SPEC-k9q0: a pending row names its test in full and cuts the reason at 200 characters, without line breaks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, TESTED, ledger, makeRepo, pendingMarker, req, runTests, violations } from "../test-support/run.ts";

const waiting = "REQ-0003";
const done = "REQ-0002";
const limit = 200;
const fits = "ちょうど\n200 字";
const long = "長い名前".repeat(60);
const reason = (length: number) => `1 行目\n${"あ".repeat(length - "1 行目\n".length)}`;
const oneLine = (text: string) => text.replaceAll("\n", " ");
const fails = (...tests: { name: string; reason: string }[]) => ['import { test } from "node:test";', ...tests.map(({ name, reason }) =>
  `test(${JSON.stringify(name)}, () => { throw new Error(${JSON.stringify(reason)}); });`), ""].join("\n");

// どの test も、この 1 回の結果を読む。
const rows = violations(runTests(makeRepo({
  "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, TESTED, req(done, 'verify: "test"')),
  [`ledger/pending/${waiting}.cue`]: pendingMarker(waiting),
  [`acceptance/${waiting}.a.test.ts`]: fails({ name: fits, reason: reason(limit) }, { name: long, reason: reason(limit + 1) }),
  [`acceptance/${done}.b.test.ts`]: fails({ name: "実装済み", reason: reason(limit + 1) }),
})));

test("実装待ちの理由が 200 字までなら、名前と理由の改行を空白に変えて、すべて書く", () => {
  const row = rows.find(({ message }) => message.includes(oneLine(fits)));
  assert.ok(row, "改行を空白に変えた名前がない");
  assert.ok(row.message.includes(oneLine(reason(limit))), row.message);
});

test("実装待ちの理由が 200 字を超えると、理由だけを 200 字で切り、違反の理由は切らない", () => {
  const cut = rows.find(({ message }) => message.includes(long));
  assert.ok(cut, "名前を切っている");
  assert.ok(cut.message.includes(oneLine(reason(limit + 1)).slice(0, limit)), cut.message);
  assert.ok(!cut.message.includes(oneLine(reason(limit + 1))), "201 字目を書いている");

  const violation = rows.find(({ id }) => id === done);
  assert.ok(violation?.message.includes(reason(limit + 1)), "違反の理由を切っている");
});
