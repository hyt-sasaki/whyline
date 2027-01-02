// SPEC-3qxr: the errors in a definition file become one violation per ID, naming each field and value.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, check, ledger, makeRepo, violations, type Violation } from "../test-support/run.ts";

const goal = (id: string, fields: string) => `nodes: "${id}": {kind: "Goal", metric: "m", budget: "b", ${fields}}`;
const requirement = (id: string, fields: string) => `nodes: "${id}": {goal: "GOAL-0001", verify: "manual", ${fields}}`;

const misspelledField = "GOAL-0002";
const misspelledValue = "GOAL-0003";
const manyErrors = "REQ-0002";
const twoValues = "GOAL-0004";
const otherKind = "REQ-0003";
const badId = "REQ-000i";

// どの test も、この 1 回の結果を読む。
const run = check(makeRepo({
  "ledger/ledger.cue": ledger(
    GOAL, REQ, GROUP,
    goal(misspelledField, 'titel: "家計簿", status: "active"'),
    goal(misspelledValue, 'title: "家計簿", status: "activ"'),
    requirement(manyErrors, 'kind: "Req", statement: 42, category: "speed", owner: "me"'),
    goal(twoValues, 'title: "家計簿", status: "active"'),
    requirement(otherKind, 'kind: "Spec", statement: "s"'),
    requirement(badId, 'kind: "Req", statement: "s"'),
    `pending: "${badId}": true`,
    'paths: "/src/": "impl"',
    'paths: "./dev/": "check"',
  ),
  "ledger/more.cue": ledger(`nodes: "${twoValues}": {title: "日記", status: "done"}`),
}));

function only(id: string): Violation {
  const found = violations(run).filter((row) => row.id === id);
  assert.equal(found.length, 1, `${id} の違反は 1 件のはず\n${run.stderr}`);
  assert.equal(found[0].rule, "REQ-gcs4");
  return found[0];
}

function includes(text: string, words: string[]) {
  for (const word of words) assert.ok(text.includes(word), `「${word}」がない: ${text}`);
}

test("項目の名前を打ち間違えると、使えない項目と足りない項目の名前を 1 件で知らせる", () => {
  includes(only(misspelledField).message, ["titel", "title"]);
});

test("値を打ち間違えると、項目と値を 1 件で知らせ、fix に使える値を並べる", () => {
  const { message, fix } = only(misspelledValue);
  includes(message, ["status"]);
  assert.match(message, /activ(?!e)/); // 使える値の active ではなく、書いた値
  includes(fix, ["planned", "active", "done", "dropped"]);
});

test("1 つの ID に誤りがいくつあっても、型の違う値も含めて 1 件に並べる", () => {
  const { message, fix } = only(manyErrors);
  includes(message, ["owner", "statement", "42", "category", "speed"]);
  includes(fix, ["function", "interface", "quality", "constraint"]);
});

test("2 つのファイルに別々の値を書くと、食い違う項目ごとに両方の値を 1 件に並べる", () => {
  const { message } = only(twoValues);
  includes(message, ["title", "家計簿", "日記", "status", "active", "done"]);
  assert.doesNotMatch(message, /metric|budget/, "正しく書いた項目は並べない");
});

test("ID の先頭に合わない kind を書くと、kind の値を 1 件で知らせ、fix に合う kind を書く", () => {
  const { message, fix } = only(otherKind);
  includes(message, ["kind", "Spec"]);
  includes(fix, ["Req"]);
});

test("書式に合わない ID は、nodes と pending の両方に書いても、書いたとおりの ID で 1 件になる", () => {
  includes(only(badId).message, [badId]);
});

test("ID が分からない誤りは場所ごとに 1 件になり、ID ごとの違反とは別に数える", () => {
  const ids = [misspelledField, misspelledValue, manyErrors, twoValues, otherKind, badId];
  const paths = ["/src/", "./dev/"];
  const rest = violations(run).filter(({ id }) => !ids.includes(id));

  for (const path of paths) assert.equal(rest.filter(({ message }) => message.includes(`"${path}"`)).length, 1, path);
  assert.equal(violations(run).length, ids.length + paths.length);
});
