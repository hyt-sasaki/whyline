// SPEC-h9rd：whyline query requirements は、要件と仕様の 1 件ずつの状態と、終わったかを、テストを動かさずに出す。
// 防ぐ失敗：状態を出すコマンドがないと、使う側が定義ファイルを読んで数え直し、数が食い違う。
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { query } from "./query.ts";
import { ledger, makeRepo } from "../test-support/run.ts";

const goal = (id: string, confirmed: string[]) =>
  `nodes: "${id}": ${JSON.stringify({ kind: "Goal", title: "g", status: "active", metric: "m", budget: "b", confirmed })}`;

const item = (kind: "Req" | "Spec") => (id: string, verify: "test" | "manual", fields = "") =>
  `nodes: "${id}": {kind: "${kind}", goal: "GOAL-0001", statement: "s", verify: "${verify}"${fields && ", " + fields}}`;
const req = item("Req");
const spec = item("Spec");

const COUNTED = "REQ-0003"; // 別の GOAL の confirmed にある、手動で確かめる要件
/** 動かすと、ran というファイルができて落ちるテスト。 */
const leavesTrace = `import { writeFileSync } from "node:fs";
import { test } from "node:test";
test("動かすと落ちる", () => { writeFileSync("ran", ""); throw new Error("落ちた"); });
`;

const repo = makeRepo({
  // ID の順に並ぶことを見るため、逆の順に書く。
  "ledger/ledger.cue": ledger(
    spec("SPEC-0008", "test"),
    spec("SPEC-0007", "manual", 'serves: ["REQ-0005"]'),
    spec("SPEC-0006", "manual", 'serves: ["REQ-0008"]'),
    spec("SPEC-0005", "test", 'mark: "may", serves: ["REQ-0001"]'),
    spec("SPEC-0004", "test", 'mark: "undecided", issue: 1, serves: ["REQ-0007"]'),
    spec("SPEC-0003", "test", 'mark: "may", serves: ["REQ-0005", "REQ-0006"]'),
    spec("SPEC-0002", "test", 'serves: ["REQ-0005"]'),
    spec("SPEC-0001", "test", 'mark: "undecided", issue: 1, serves: ["REQ-0001"]'),
    req("REQ-0008", "test"),
    req("REQ-0007", "manual"),
    req("REQ-0006", "test"),
    req("REQ-0005", "test"),
    req("REQ-0004", "manual"),
    `nodes: "${COUNTED}": {kind: "Req", goal: "GOAL-0002", statement: "在庫の数が合う", verify: "manual"}`,
    req("REQ-0002", "test"),
    req("REQ-0001", "test"),
    goal("GOAL-0002", ["REQ-0007"]),
    goal("GOAL-0001", [COUNTED, "SPEC-0007"]),
    'pending: {"REQ-0002": true, "SPEC-0001": true}',
  ),
  "acceptance/REQ-0001.total.test.ts": leavesTrace,
  "acceptance/REQ-0001.screen.test.ts": "",
  "acceptance/REQ-0002.total.test.ts": "",
  "acceptance/REQ-0004.total.test.ts": "",
  "acceptance/SPEC-0001.total.test.ts": "",
  "acceptance/SPEC-0002.total.test.ts": "",
  "acceptance/SPEC-0004.total.test.ts": "",
  "acceptance/SPEC-0005.total.test.ts": "",
});
const run = query(repo, "requirements");
type Row = { id: string; state: string; done: boolean; tests: string[]; specs: string[] };
const rows = run.lines.map((line) => JSON.parse(line) as Row);

test("要件と仕様を ID の順に、8 つの項目を省かずに 1 行に 1 件で出し、終了コード 0 で終わる", () => {
  assert.equal(run.status, 0, run.stderr);
  const ids = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `000${n}`);
  assert.deepEqual(rows.map(({ id }) => id), [...ids.map((id) => `REQ-${id}`), ...ids.map((id) => `SPEC-${id}`)]);
  assert.deepEqual(rows.find(({ id }) => id === COUNTED), {
    id: COUNTED,
    kind: "Req",
    goal: "GOAL-0002",
    statement: "在庫の数が合う",
    state: "confirmed",
    done: true,
    tests: [],
    specs: [],
  });
  assert.deepEqual(rows.map(({ id, tests }) => [id, tests.length]).filter(([, count]) => count !== 0), [
    ["REQ-0001", 2], ["REQ-0002", 1], ["REQ-0004", 1],
    ["SPEC-0001", 1], ["SPEC-0002", 1], ["SPEC-0004", 1], ["SPEC-0005", 1],
  ]);
  assert.deepEqual(rows.find(({ id }) => id === "REQ-0002")?.tests, ["acceptance/REQ-0002.total.test.ts"]);
});

test("仕様の状態は、複数に当てはまるとき、先に書いた順で決まる", () => {
  assert.deepEqual(rows.filter(({ id }) => id.startsWith("SPEC")).map(({ id, state, done }) => [id, state, done]), [
    ["SPEC-0001", "pending", false], // 未決で、テストもある
    ["SPEC-0002", "tested", true],
    ["SPEC-0003", "may", true],
    ["SPEC-0004", "undecided", false], // テストがある
    ["SPEC-0005", "tested", true], // どちらでもよい仕様で、テストがある
    ["SPEC-0006", "manual", false],
    ["SPEC-0007", "confirmed", true],
    ["SPEC-0008", "untested", false],
  ]);
});

test("要件は、つながる仕様がすべて済んだときだけ、終わったとする", () => {
  assert.deepEqual(rows.filter(({ id }) => id.startsWith("REQ")).map(({ id, state, done, specs }) => [id, state, done, specs.toSorted()]), [
    ["REQ-0001", "tested", false, ["SPEC-0001", "SPEC-0005"]], // テストはあるが、仕様が実装待ち
    ["REQ-0002", "pending", false, []], // テストがある
    ["REQ-0003", "confirmed", true, []],
    ["REQ-0004", "manual", false, []], // テストがある
    ["REQ-0005", "specs", true, ["SPEC-0002", "SPEC-0003", "SPEC-0007"]], // 済んだ 3 通りの仕様
    ["REQ-0006", "untested", false, ["SPEC-0003"]], // どちらでもよい仕様だけ
    ["REQ-0007", "confirmed", false, ["SPEC-0004"]], // 仕様が未決
    ["REQ-0008", "specs", false, ["SPEC-0006"]], // 仕様が人の確認待ち
  ]);
});

test("テストは動かさず、done がテストの合格を表さないことを標準エラーに書く", () => {
  assert.equal(rows.find(({ id }) => id === "REQ-0001")?.state, "tested");
  assert.equal(existsSync(join(repo, "ran")), false);
  assert.match(run.stderr, /done.*合格/);
});
