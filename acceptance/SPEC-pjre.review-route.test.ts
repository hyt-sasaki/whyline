// SPEC-pjre：whyline route は、変えたパスごとの読み方を ledger/paths.cue の reads で決め、いちばん重いものを PR の区分にする。
// 防ぐ失敗：同じ PR で reads を軽く書き換えて、人が差分を読まずに済ませる。読み方の書き忘れが、軽いほうに倒れる。
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { repo, table } from "./path-rows.ts";
import type { Edits } from "../test-support/commit.ts";
import { lines } from "./route.ts";
import { ledger, pendingMarker } from "../test-support/run.ts";

const READS = { "docs/": "drift", "docs/spec/": "summary", "ledger/": "summary" };

test("いちばん長く当たる先頭の読み方になり、どの先頭にも当たらなければ「差分を読む」になる", async (t) => {
  const { reads } = await changed(t, {
    "docs/note.md": "2\n",
    "docs/spec/a.md": "2\n",
    "src/a.ts": "2\n",
    "lib/new.ts": "2\n",
  });

  assert.deepEqual(reads, {
    diff: ["lib/new.ts", "src/a.ts"],
    summary: ["docs/spec/a.md"],
    drift: ["docs/note.md"],
  });
});

test("PR の区分は、変えたパスの読み方のうち、いちばん重いものになる", async (t) => {
  const drift = { "docs/note.md": "2\n" };
  const summary = { "docs/spec/a.md": "2\n" };
  const diff = { "rules/x.rq": "2\n" };

  const routes = await Promise.all([
    changed(t, drift),
    changed(t, { ...drift, ...summary }),
    changed(t, { ...drift, ...summary, ...diff }),
  ]);

  assert.deepEqual(routes.map(({ route }) => route), ["drift", "summary", "diff"]);
});

test("受け入れテストが読むファイルは、「ずれだけ見る」と書いた場所にあっても「差分を読む」になる", async (t) => {
  const { reads } = await changed(t, { "docs/expected.json": "[]\n", "docs/note.md": "2\n" });

  assert.deepEqual(reads, { diff: ["docs/expected.json"], summary: [], drift: ["docs/note.md"] });
});

test("同じ差分で reads を書き換えても、読み方は軽くならない。重くはなる", async (t) => {
  const { reads } = await changed(t, {
    "ledger/paths.cue": withReads({
      "docs/": "diff", // ずれだけ見る → 差分を読む
      "docs/spec/": "drift", // 要点を読む → ずれだけ見る
      "ledger/": "summary",
      "rules/": "drift", // 書いていなかった（差分を読む） → ずれだけ見る
    }),
    "docs/note.md": "2\n",
    "docs/spec/a.md": "2\n",
    "rules/x.rq": "2\n",
  });

  assert.deepEqual(reads, {
    diff: ["docs/note.md", "rules/x.rq"],
    summary: ["docs/spec/a.md", "ledger/paths.cue"],
    drift: [],
  });
});

test("ファイルを移したら、元のパスと先のパスの両方を数える", async (t) => {
  const { route, reads } = await changed(t, { "rules/x.rq": null, "docs/x.rq": "\n" });

  assert.deepEqual(reads, { diff: ["rules/x.rq"], summary: [], drift: ["docs/x.rq"] });
  assert.equal(route, "diff");
});

test("実装待ちの印の削除は数えない。印を書き換えたときは数える", async (t) => {
  const marker = "ledger/pending/REQ-0001.cue";
  const [removed, edited] = await Promise.all([
    changed(t, { [marker]: null }),
    changed(t, { [marker]: ledger() }),
  ]);

  assert.equal(removed.route, "drift", "数えるパスがない");
  assert.deepEqual(removed.reads, { diff: [], summary: [], drift: [] });
  assert.deepEqual(edited.reads, { diff: [], summary: [marker], drift: [] });
});

test("差分が大きくても、読み方は変わらない", async (t) => {
  const { route, reads } = await changed(t, {
    "docs/long.md": lines(5000),
    "docs/image.png": new Uint8Array([0, 1, 2, 0]),
    "docs/old.md": null, // 5,000 行の削除
  });

  assert.deepEqual(reads, { diff: [], summary: [], drift: ["docs/image.png", "docs/long.md", "docs/old.md"] });
  assert.equal(route, "drift");
});

// ---- 準備と読み取り ----

function withReads(reads: Record<string, string>): string {
  return table() + `reads: ${JSON.stringify(reads)}\n`;
}

/** READS を書いた main の上に、変更を 1 つのコミットで入れて whyline route を動かす。 */
async function changed(t: TestContext, edits: Edits) {
  const r = repo(t, {
    "ledger/paths.cue": withReads(READS),
    "ledger/pending/REQ-0001.cue": pendingMarker("REQ-0001"),
    "acceptance/REQ-0001.flow.test.ts": `import { readFileSync } from "node:fs";\nreadFileSync("docs/expected.json", "utf8");\n`,
    "docs/expected.json": "{}\n",
    "docs/spec/a.md": "\n",
    "docs/old.md": lines(5000),
  });
  r.commit(edits);
  return await r.route();
}
