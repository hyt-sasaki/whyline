// SPEC-r6pj：ledger/paths.cue の reads に書いた先頭も、いちばん上のフォルダーがあるのに当たるファイルがなければ、
// SPEC-8x8h の違反になる。
// 防ぐ失敗：フォルダーの名前を書き間違えた行が働かず、選んだはずの読み方にならない。
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { repo, table } from "./path-rows.ts";
import { assertClean, violations } from "../test-support/run.ts";

test("reads に書いた先頭に当たるファイルがなければ、先頭ごとに違反になる。当たるか、いちばん上のフォルダーがなければ通る", async (t) => {
  const [bad, good] = await Promise.all([
    checked(t, {
      "docs/gide/": "drift", // フォルダーの名前の書き間違い
      "docs/nite.md": "drift", // ファイルの名前の書き間違い
    }),
    checked(t, {
      "docs/": "drift",
      "docs/note.md": "summary",
      "site/": "drift", // まだないフォルダー
    }),
  ]);

  assert.equal(bad.status, 1, bad.stderr);
  const messages = violations(bad).filter(({ rule }) => rule === "SPEC-8x8h").map(({ message }) => message);
  assert.equal(messages.length, 2, bad.lines.join("\n"));
  for (const prefix of ["docs/gide/", "docs/nite.md"]) {
    assert.equal(messages.filter((message) => message.includes(prefix)).length, 1, `${prefix}: ${messages.join("\n")}`);
  }
  assertClean(good, "当たる先頭");
});

function checked(t: TestContext, reads: Record<string, string>) {
  return repo(t, { "ledger/paths.cue": table() + `reads: ${JSON.stringify(reads)}\n` }).check();
}
