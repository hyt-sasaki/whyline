// SPEC-5tdj：基点にあったパスの分類（paths）が手元に 1 行もなくなったら、違反にする。
// 防ぐ失敗：分類を消すだけで、検査側と実装側を混ぜた変更（SPEC-2cmn）が止まらなくなる。
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { TABLE } from "./path-rows.ts";
import { commit, type Edits } from "../test-support/commit.ts";
import { whyline } from "./route.ts";
import { GOAL, GROUP, REQ, ledger, makeRepo, violations } from "../test-support/run.ts";

const LEDGER_ROW = `paths: "ledger/": "contract"`;
const SRC_ROW = `paths: "src/": "impl"`;
const NEW_KINDS_ROW = `kinds: "ledger/": "spec"`;

const REMOVALS: Record<string, Edits> = {
  "分類のファイルごと消す": { [TABLE]: null },
  "分類のファイルと、分類していたファイルを一緒に消す": { [TABLE]: null, "src/a.ts": null },
};

for (const [how, edits] of Object.entries(REMOVALS)) {
  test(`${how}と、違反になり、前の行を戻すよう案内する`, async () => {
    const repo = repository();
    commit(repo, edits);

    await assertRemoved(repo);
  });
}

test("分類の行だけを消すときは、1 行でも残っていれば違反にせず、最後の 1 行を消すと、コミットする前でも違反にする", async () => {
  // GIVEN src/ の分類を、src/ のファイルと一緒に消した
  const repo = repository();
  commit(repo, { [TABLE]: ledger(LEDGER_ROW), "src/a.ts": null });
  // THEN 違反にならない
  const kept = await whyline(repo, "check");
  assert.equal(kept.status, 0, output(kept));

  // WHEN 残った 1 行を消し、変更の種類（kinds）だけを書く。コミットはしない
  writeFileSync(join(repo, TABLE), ledger(NEW_KINDS_ROW));
  // THEN 違反になる
  await assertRemoved(repo);
});

// ---- 準備と読み取り ----

function repository(): string {
  return makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    [TABLE]: ledger(LEDGER_ROW, SRC_ROW),
    "src/a.ts": "\n",
  });
}

const output = (run: { lines: string[]; stderr: string }) => [run.stderr, ...run.lines].join("\n");

async function assertRemoved(repo: string): Promise<void> {
  const run = await whyline(repo, "check");
  assert.equal(run.status, 1, output(run));
  // 検査側と実装側を一緒に消せば SPEC-2cmn の違反も出るので、この仕様の違反だけを数える。
  const found = violations(run).filter(({ rule }) => rule === "SPEC-5tdj");
  assert.equal(found.length, 1, output(run));
  assert.ok(found[0].fix.includes(TABLE), found[0].fix);
  assert.match(found[0].fix, /戻/);
}
