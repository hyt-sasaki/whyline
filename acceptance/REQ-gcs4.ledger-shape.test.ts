// REQ-gcs4: an undefined field, a wrong type, or an ID out of format in the ledger is a violation.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, REQ, GROUP, KIT, assertClean, check, ledger, makeRepo, spec, violations } from "./run.ts";

function run(...lines: string[]) {
  return check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, ...lines) }));
}

const legacy = 'legacy_spec_ids: ["REQ-0009"]';
const categorized = (id: string, category: string) => REQ.replace("REQ-0001", id).replace(/}$/, `, category: "${category}"}`);
const characteristic = (id: string, fields: string) =>
  `nodes: "${id}": {kind: "Characteristic", name: "n", scenario: "s", importance: "high", difficulty: "high", concerns: ["GOAL-0001"], ${fields}}`;

test("each malformed node is reported under its own ID", async (t) => {
  const cases: [name: string, id: string, node: (id: string) => string][] = [
    ["an undefined field", "REQ-0002", (id) => `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual", owner: "x"}`],
    ["a wrong type", "REQ-0003", (id) => `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: 1, verify: "manual"}`],
    ["a letter outside the ID alphabet", "REQ-000i", (id) => `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}`],
    ["a short ID", "REQ-1", (id) => REQ.replace("REQ-0001", id)],
    ["an unknown category", "REQ-0004", (id) => categorized(id, "other")],
    ["an undecided Spec without an Issue", "SPEC-0001", (id) => spec(id, 'mark: "undecided"')],
    ["an unknown mark", "SPEC-0002", (id) => spec(id, 'mark: "free"')],
    ["an empty serves list", "SPEC-0003", (id) => spec(id, 'mark: "may", serves: []')],
    ["a goal in serves", "SPEC-0004", (id) => spec(id, 'mark: "may", serves: ["GOAL-0001"]')],
    ["a non-legacy Req ID on a Spec", "REQ-0008", (id) => spec(id, 'mark: "may"')],
    ["top without a rank", "CHAR-0001", (id) => characteristic(id, 'status: "top", checked_by: ["REQ-0001"]')],
    ["top without checked_by", "CHAR-0002", (id) => characteristic(id, 'status: "top", rank: 1')],
    ["top with an empty checked_by", "CHAR-0003", (id) => characteristic(id, 'status: "top", rank: 1, checked_by: []')],
    ["guarded with a rank", "CHAR-0004", (id) => characteristic(id, 'status: "guarded", rank: 1, checked_by: ["REQ-0001"]')],
    ["given up with a rank", "CHAR-0005", (id) => characteristic(id, 'status: "given_up", rank: 1')],
  ];
  const result = run(legacy, ...cases.map(([, id, node]) => node(id)));
  const ids = new Set(violations(result).filter(({ rule, verdict }) => rule === "REQ-gcs4" && verdict === "violation").map(({ id }) => id));
  for (const [name, id, node] of cases) {
    await t.test(name, () => assert.ok(ids.has(id), `${name}: missing ${id}\n${node(id)}\n${result.stderr}`));
  }
  assert.equal(result.status, 1, result.stderr);
});

test("a way to verify that the user cannot choose is reported with the ways that can be chosen", () => {
  const bad = { "REQ-0002": REQ.replace("REQ-0001", "REQ-0002"), "SPEC-0001": spec("SPEC-0001", 'mark: "may"') };
  const lines = Object.values(bad).map((node) => node.replace(/verify: "\w+"/, 'verify: "rule"'));
  const result = run(...lines);
  for (const id of Object.keys(bad)) {
    assert.ok(violations(result).some((row) => row.rule === "REQ-gcs4" && row.id === id && /verify は test か manual/.test(row.message)),
      `${id}\n${result.lines.join("\n")}`);
  }
});

test("a prefix that git never prints is reported for each field and path", () => {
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

test("the same ledger without the mistake passes", () => {
  assertClean(run());
});

test("prefixes with dots inside a name pass, and an unknown change kind does not", () => {
  const lines = ['paths: "ledger/": "contract"', 'paths: ".github/": "hard"', 'paths: "app/[id]/page..tsx": "impl"', 'kinds: "ledger/": "spec"'];
  assertClean(run(...lines), "valid prefixes");
  const bad = run('kinds: "dev/": "development"');
  const output = ["unknown kind: dev/ development", bad.stderr, ...bad.lines].join("\n");
  assert.equal(bad.status, 1, output);
  assert.ok(violations(bad).some(({ rule, message }) => rule === "REQ-gcs4" && message.includes("dev/")), output);
});

test("each of the four allowed categories passes", () => {
  const lines = ["function", "interface", "quality", "constraint"].map((name, i) => categorized(`REQ-000${i + 2}`, name));
  assertClean(run(...lines), lines.join("\n"));
});

test("a Spec may have a mark, serve a Req or use a listed legacy ID", () => {
  const lines = [spec("SPEC-0001", 'mark: "undecided", issue: 3'), spec("SPEC-0002", 'mark: "may", serves: ["REQ-0001"]'),
    spec("REQ-0009", 'mark: "may"'), legacy];
  assertClean(run(...lines), lines.join("\n"));
});

test("characteristics whose fields match their status pass", () => {
  const lines = [characteristic("CHAR-0001", 'status: "top", rank: 1, checked_by: ["REQ-0001"]'), characteristic("CHAR-0002", 'status: "guarded"')];
  assertClean(run(...lines), lines.join("\n"));
});
