import assert from "node:assert/strict";
import { test } from "node:test";
import { publishArtifactsStatus } from "../.github/workflows/pr-metadata.ts";

const head = "a".repeat(40);
const body = "## 自動の検査のほかに確かめたこと\nなし";
const snapshot = { head, body, base: "b".repeat(40), open: true, changedFileCount: 1 };

test("対象ファイルの移動、現 head、印の有無で commit status が決まる", async () => {
  for (const [html, expected] of [["<html></html>", "pending"], [`<!-- explainer-check: ok ${head} -->`, "success"]]) {
    const calls: unknown[] = [];
    await publishArtifactsStatus({
      readPull: async () => snapshot,
      readFiles: async () => [{ filename: "dev/f.ts", previous_filename: "src/f.ts" }],
      readArtifacts: async (ref) => {
        assert.equal(ref, head);
        return [{ name: "explainer", type: "embedded_html", commit_oid: head, body: html }];
      },
      publish: async (ref, status) => { calls.push([ref, status.state]); },
    });
    assert.deepEqual(calls, [[head, expected]]);
  }
});

test("取得不全を Artifacts の成功にせず、待ちにする", async () => {
  const calls: string[] = [];
  await assert.rejects(() => publishArtifactsStatus({
    readPull: async () => snapshot,
    readFiles: async () => [],
    readArtifacts: async () => { assert.fail("差分が不明なまま読まない"); },
    publish: async (_, status) => { calls.push(status.state); },
  }), /読めません/);
  assert.deepEqual(calls, ["pending"]);
});

test("判定中に本文が編集されたら、古い判定を同じ head に送らない", async () => {
  let reads = 0;
  await publishArtifactsStatus({
    readPull: async () => ++reads === 1 ? snapshot : { ...snapshot, body: body + "（変更）" },
    readFiles: async () => [{ filename: "AGENTS.md" }],
    readArtifacts: async () => { assert.fail("不要なら読まない"); },
    publish: async () => { assert.fail("以前の本文に対する判定を送らない"); },
  });
  assert.equal(reads, 2);
});
