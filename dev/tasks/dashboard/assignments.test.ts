import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { tableField, tableFile } from "./assignments.ts";

// 実際の表を書き換えず、同じスキーマに例を渡す。
function vet(entries: readonly object[], places: readonly object[]) {
  return spawnSync("cue", ["vet", tableFile, "-d", `${tableField}.#Table`, "json:", "-"], {
    input: JSON.stringify({ entries, places }), encoding: "utf8", timeout: 15_000,
  });
}

const entries = [{ name: "一覧", type: "screen" }, { name: "GET /items", type: "api" }];
const screen = { id: "REQ-0001", entry: "一覧", condition: "正常系" };
const api = { id: "REQ-0002", entry: "GET /items", condition: "出力・終了" };

test("画面と API も入口にできる", () => {
  const result = vet(entries, [screen, api]);
  assert.equal(result.status, 0, result.stderr);
});

test("未知の種類・入口・条件、入口名と要件 ID の重複を CUE で拒む", () => {
  for (const [names, places, reason] of [
    [[{ name: "一覧", type: "unknown" }], [screen], /type/],
    [entries, [{ ...screen, entry: "詳細" }], /entry/],
    [entries, [{ ...screen, condition: "未知" }], /condition/],
    [[...entries, { name: "一覧", type: "cli" }], [screen], /一覧/],
    [entries, [screen, { ...api, id: screen.id }], /REQ-0001/],
    [entries, [screen, screen], /REQ-0001/],
  ] as const) {
    const result = vet(names, places);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, reason);
  }
});
