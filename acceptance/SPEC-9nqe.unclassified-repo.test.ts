// SPEC-9nqe：パスの分類（paths）が 1 行もなければ、違反にせず、そのために調べていない検査を知らせる。
// 防ぐ失敗：分類がないだけの「違反 0」が、検査側と実装側を混ぜていない（SPEC-2cmn）という意味に読まれる。
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { TABLE } from "./path-rows.ts";
import { GOAL, GROUP, REQ, assertClean, check, ledger, makeRepo } from "../test-support/run.ts";

const CLASSES = [`paths: "ledger/": "contract"`, `paths: "src/": "impl"`];
const KINDS = `kinds: "src/": "product"`;

/** 検査の名前に入っているはずの言葉。名前の全体は決めない。 */
const NAME_WORDS: Record<string, string> = {
  "SPEC-2cmn": "実装側",
  "SPEC-zvpj": "分類のない",
  "SPEC-8x8h": "当たる",
};

test("分類のファイルがないと、違反にせず、調べていない検査 3 つの番号と名前を出す", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    "src/a.ts": "\n",
  });

  assert.deepEqual(unchecked(repo), ["SPEC-2cmn", "SPEC-8x8h", "SPEC-zvpj"]);
});

test("変更の種類（kinds）だけがあれば SPEC-8x8h は調べるので入れず、分類も書けば、コミットする前でも何も知らせない", () => {
  // GIVEN 変更の種類だけが書いてある
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    [TABLE]: ledger(KINDS),
    "src/a.ts": "\n",
  });
  // THEN 分類がないと調べられない 2 つだけを出す
  assert.deepEqual(unchecked(repo), ["SPEC-2cmn", "SPEC-zvpj"]);

  // WHEN 分類を書く。コミットはしない
  writeFileSync(join(repo, TABLE), ledger(KINDS, ...CLASSES));
  // THEN 調べていない検査を出さない
  assert.deepEqual(unchecked(repo), []);
});

// ---- 読み取り ----

/** 違反がないことを確かめ、「調べていない」と知らせた検査の番号を返す。知らせがなければ空。 */
function unchecked(repo: string): string[] {
  const run = check(repo);
  assertClean(run);

  const lines = run.stderr.trimEnd().split("\n");
  const range = lines.findIndex((line) => line.match(/\b[0-9a-f]{40}\b/g)?.length === 2); // SPEC-3a8s の範囲
  assert.notEqual(range, -1, run.stderr);
  const notice = lines.slice(range + 1).join("\n");
  if (notice === "") return [];

  const [reason, ...named] = notice.split(/(?=SPEC-[0-9a-z]{4})/);
  assert.ok(reason.includes(TABLE), `分類がないことを知らせていない：${notice}`);
  assert.match(notice, /調べてい(ない|ません)/);
  return named.map((part) => {
    const id = part.slice(0, "SPEC-2cmn".length);
    assert.ok(part.includes(NAME_WORDS[id]), `${id} の名前がない：${part}`);
    return id;
  }).sort();
}
