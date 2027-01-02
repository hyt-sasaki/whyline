import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";
import { GOAL, GROUP, REQ, check, ledger, makeRepo, spec, violations } from "../../test-support/run.ts";

const goal = (id: string, fields: string) => `nodes: "${id}": {kind: "Goal", title: "t", metric: "m", budget: "b", ${fields}}`;

test("項目の中の項目、リスト、2 か所に書いた同じ間違いも、ID ごとに 1 件で、書いた値と使える値を示す", (t) => {
  const cases: [id: string, node: string, message: string, fix: string][] = [
    ["GOAL-0002", goal("GOAL-0002", 'status: "active", usage: [{text: 1, sauce: "x"}]'),
      "使えない項目 usage.0.sauce（@）。足りない項目 usage.0.source。usage.0.text に使えない値 1（@）。",
      "usage.0.sauce を消すか、正しい名前に直してください。usage.0.source を足してください。usage.0.text は文字列にしてください。"],
    ["GOAL-0004", 'nodes: "GOAL-0004": {kind: "Goal", status: "active", metric: "m", budget: "b", 説明: "x"}',
      "足りない項目 title。使えない項目 説明（@）。", "title を足してください。説明 を消すか、正しい名前に直してください。"],
    ["GOAL-0003", goal("GOAL-0003", 'status: "activ"') + `\nnodes: "GOAL-0003": status: "activ"`,
      'status に使えない値 "activ"（@）。', "status は active か done か dropped か planned にしてください。"],
    ["REQ-0002", REQ.replace("REQ-0001", "REQ-0002").replace(/verify: "\w+"/, 'verify: "rule"'),
      'verify に使えない値 "rule"（@）。verify は test か manual にしてください。', "verify は test か manual にしてください。"],
    ["SPEC-0001", spec("SPEC-0001", 'mark: "may", serves: []'), "serves に使えない値 []。", "serves は 1 件以上のリストにしてください。"],
    ["SPEC-0002", spec("SPEC-0002", 'mark: "a\\" and \\"b"'), 'mark に使えない値 "a\\" and \\"b"（@）。', "mark は may か undecided にしてください。"],
    ["CHAR-0001", 'nodes: "CHAR-0001": {kind: "Characteristic", name: "n", scenario: "s", importance: "high", difficulty: "high", status: "top", concerns: ["GOAL-0001"], checked_by: ["REQ-0001"]}',
      "足りない項目 rank。", "rank を足してください。rank は 1 か 2 か 3 にしてください。"],
    ["FOO-0001", 'nodes: "FOO-0001": {kind: "Req"}', "ID の先頭は GOAL-、GROUP-、REQ-、SPEC-、DEC-、CHAR- のどれかにしてください。",
      "ID の先頭は GOAL-、GROUP-、REQ-、SPEC-、DEC-、CHAR- のどれかにしてください。"],
  ];
  const cwd = makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, ...cases.map(([, node]) => node)) });
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const found = violations(check(cwd)).map(({ id, message, fix }) => [id, message.replace(/ledger\/ledger\.cue:\d+:\d+/g, "@"), fix]);
  assert.deepEqual(Object.fromEntries(found.map(([id, ...rest]) => [id, rest])), Object.fromEntries(cases.map(([id, , message, fix]) => [id, [message, fix]])));
  assert.equal(found.length, cases.length);
});

test("項目の書き忘れだけのときも、ID ごとに 1 件で、足りない項目を示す", (t) => {
  const cwd = makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP,
    'nodes: "GOAL-0002": {kind: "Goal", status: "active"}',
    'nodes: "GOAL-0003": {kind: "Goal", title: "t", metric: "m", budget: "b"}',
    'nodes: "CHAR-0001": {kind: "Characteristic", name: "n", scenario: "s", importance: "high", difficulty: "high", concerns: ["GOAL-0001"]}') });
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  assert.deepEqual(violations(check(cwd)).map(({ id, message }) => [id, message]).sort(([a], [b]) => a.localeCompare(b)), [
    ["CHAR-0001", "足りない項目 status。"],
    ["GOAL-0002", "足りない項目 budget。足りない項目 metric。足りない項目 title。"],
    ["GOAL-0003", "足りない項目 status。"],
  ]);
});

test("CUE として読めないファイルは、場所と CUE の説明を 1 件で示す", (t) => {
  const cwd = makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP), "ledger/broken.cue": 'package ledger\nnodes: "REQ-0002": {\n' });
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const [broken, ...rest] = violations(check(cwd));
  assert.deepEqual(rest, []);
  assert.match(broken.message, /^expected '}', found 'EOF'（ledger\/broken\.cue:2:\d+）$/);
  assert.match(broken.fix, /^ledger\/broken\.cue:2:\d+ を、/);
});
