import assert from "node:assert/strict";
import { test } from "node:test";
import { CANNOT_EVALUATE } from "../src/kernel/evaluability.ts";
import { impactRepo, query } from "./query.ts";

const repo = impactRepo();

test("query impact は 1 行に 1 件、REQ の ID と受け入れテストのパスを名前の順に出す", () => {
  const result = query(repo, "impact", "REQ-0001");
  assert.equal(result.status, 0, result.stderr);
  // REQ-00011.a.test.ts は REQ-0001 の名前で始まるが、ID のあとが . でないので含めない。
  assert.deepEqual(result.lines.map((l) => JSON.parse(l) as unknown), [
    { req: "REQ-0001", tests: ["acceptance/REQ-0001.a.test.ts", "acceptance/REQ-0001.b.test.ts"] },
  ]);
});

test("受け入れテストのない REQ は tests が空の配列になる", () => {
  const result = query(repo, "impact", "GROUP-0001");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.lines.map((l) => JSON.parse(l) as unknown), [{ req: "REQ-0004", tests: [] }]);
});

test("影響を受ける REQ がなければ何も出さずに 0 で終わる", () => {
  const result = query(repo, "impact", "DEC-000b");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.lines, []);
});

test("定義ファイルにない ID は評価できない（終了コード 2）", () => {
  const result = query(repo, "impact", "GOAL-zzzz");
  assert.equal(result.status, CANNOT_EVALUATE, result.lines.join("\n"));
  assert.deepEqual(result.lines, []);
  assert.match(result.stderr, /GOAL-zzzz/);
});
