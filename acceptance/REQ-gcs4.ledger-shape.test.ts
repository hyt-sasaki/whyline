// REQ-gcs4: an undefined field, a wrong type, or an ID out of format in the ledger is a violation.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, REQ, GROUP, KIT, assertClean, check, ledger, makeRepo, spec, violations } from "./run.ts";

function run(...lines: string[]) {
  return check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, ...lines) }));
}

const categorized = (id: string, category: string) => REQ.replace("REQ-0001", id).replace(/}$/, `, category: "${category}"}`);
const characteristic = (id: string, fields: string) =>
  `nodes: "${id}": {kind: "Characteristic", name: "n", scenario: "s", importance: "high", difficulty: "high", concerns: ["GOAL-0001"], ${fields}}`;

test("形の誤ったノードがいくつもあると、それぞれの ID で違反を知らせる", async (t) => {
  const cases: [name: string, id: string, node: (id: string) => string][] = [
    ["定義にないフィールドがある", "REQ-0002", (id) => `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual", owner: "x"}`],
    ["値の型が違う", "REQ-0003", (id) => `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: 1, verify: "manual"}`],
    ["ID に使えない文字がある", "REQ-000i", (id) => `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}`],
    ["ID が短い", "REQ-1", (id) => REQ.replace("REQ-0001", id)],
    ["知らない category を書いた", "REQ-0004", (id) => categorized(id, "other")],
    ["未決の仕様に Issue の番号がない", "SPEC-0001", (id) => spec(id, 'mark: "undecided"')],
    ["知らない mark を書いた", "SPEC-0002", (id) => spec(id, 'mark: "free"')],
    ["serves が空", "SPEC-0003", (id) => spec(id, 'mark: "may", serves: []')],
    ["serves に GOAL を書いた", "SPEC-0004", (id) => spec(id, 'mark: "may", serves: ["GOAL-0001"]')],
    ["仕様に REQ- の番号を付けた", "REQ-0008", (id) => spec(id, 'mark: "may"')],
    ["top なのに rank がない", "CHAR-0001", (id) => characteristic(id, 'status: "top", checked_by: ["REQ-0001"]')],
    ["top なのに checked_by がない", "CHAR-0002", (id) => characteristic(id, 'status: "top", rank: 1')],
    ["top なのに checked_by が空", "CHAR-0003", (id) => characteristic(id, 'status: "top", rank: 1, checked_by: []')],
    ["guarded なのに rank がある", "CHAR-0004", (id) => characteristic(id, 'status: "guarded", rank: 1, checked_by: ["REQ-0001"]')],
    ["given_up なのに rank がある", "CHAR-0005", (id) => characteristic(id, 'status: "given_up", rank: 1')],
  ];
  const result = run(...cases.map(([, id, node]) => node(id)));
  const ids = new Set(violations(result).filter(({ rule, verdict }) => rule === "REQ-gcs4" && verdict === "violation").map(({ id }) => id));
  for (const [name, id, node] of cases) {
    await t.test(name, () => assert.ok(ids.has(id), `${name}: missing ${id}\n${node(id)}\n${result.stderr}`));
  }
  assert.equal(result.status, 1, result.stderr);
});

test("利用者が選べない確かめ方を書くと、選べるものを示して違反にする", () => {
  const bad = { "REQ-0002": REQ.replace("REQ-0001", "REQ-0002"), "SPEC-0001": spec("SPEC-0001", 'mark: "may"') };
  const lines = Object.values(bad).map((node) => node.replace(/verify: "\w+"/, 'verify: "rule"'));
  const result = run(...lines);
  for (const id of Object.keys(bad)) {
    assert.ok(violations(result).some((row) => row.rule === "REQ-gcs4" && row.id === id && /verify は test か manual/.test(row.message)),
      `${id}\n${result.lines.join("\n")}`);
  }
});

test("git が出力しない形のパスを書くと、フィールドとパスごとに違反を知らせる", () => {
  const prefixes = ["", "/src/", "./src/", "src/../rules/", "src//a.ts", "src/*.ts", "src\\a.ts"];
  const cases = Object.entries({ paths: "impl", kinds: "product" }).flatMap(([field, value]) =>
    prefixes.map((prefix) => ({ field, key: JSON.stringify(prefix), value })));
  const result = run(...cases.map(({ field, key, value }) => `${field}: ${key}: "${value}"`));
  // The hint's wording lives in the schema only.
  const hint = execFileSync("cue", ["export", join(KIT, "ledger/schema.cue"), "-e", "#PrefixHint", "--out", "text"], { encoding: "utf8" }).trim();
  const hits = violations(result).filter(({ rule, verdict, message }) =>
    rule === "REQ-gcs4" && verdict === "violation" && message.includes(hint));
  for (const { field, key } of cases) {
    const path = `${field}.${key}:`;
    assert.ok(hits.some(({ message }) => message.startsWith(path)), `missing prefix diagnostic for ${path}\n${result.lines.join("\n")}`);
  }
  assert.equal(result.status, 1, result.stderr);
});

test("誤りのない定義ファイルは、検査に通る", () => {
  assertClean(run());
});

test("名前の中に点があるパスは通り、知らない変更の種類は違反になる", () => {
  const lines = ['paths: "ledger/": "contract"', 'paths: ".github/": "hard"', 'paths: "app/[id]/page..tsx": "impl"', 'kinds: "ledger/": "spec"'];
  assertClean(run(...lines), "valid prefixes");
  const bad = run('kinds: "dev/": "development"');
  const output = ["unknown kind: dev/ development", bad.stderr, ...bad.lines].join("\n");
  assert.equal(bad.status, 1, output);
  assert.ok(violations(bad).some(({ rule, message }) => rule === "REQ-gcs4" && message.includes("dev/")), output);
});

test("決められた 4 つの category は、どれも検査に通る", () => {
  const lines = ["function", "interface", "quality", "constraint"].map((name, i) => categorized(`REQ-000${i + 2}`, name));
  assertClean(run(...lines), lines.join("\n"));
});

test("仕様に mark や serves を書いても、検査に通る", () => {
  const lines = [spec("SPEC-0001", 'mark: "undecided", issue: 3'), spec("SPEC-0002", 'mark: "may", serves: ["REQ-0001"]')];
  assertClean(run(...lines), lines.join("\n"));
});

test("status に合ったフィールドを書いた特性は、検査に通る", () => {
  const lines = [characteristic("CHAR-0001", 'status: "top", rank: 1, checked_by: ["REQ-0001"]'), characteristic("CHAR-0002", 'status: "guarded"')];
  assertClean(run(...lines), lines.join("\n"));
});
