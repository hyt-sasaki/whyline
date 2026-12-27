// REQ-gcs4: an undefined field, a wrong type, or an ID out of format in the ledger is a violation.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, GROUP, assertClean, check, ledger, makeRepo, spec, violations } from "./run.ts";

const cases: Record<string, string[]> = {
  "an undefined field": [
    GOAL,
    `nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule", owner: "x"}`,
    GROUP,
  ],
  "a wrong type": [GOAL, `nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: 1, verify: "rule"}`, GROUP],
  "an ID out of format": [
    GOAL,
    REQ,
    // "i" is not in the ID alphabet.
    `nodes: "REQ-000i": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule"}`,
    REQ.replace("REQ-0001", "REQ-1"),
    GROUP,
  ],
};

for (const [name, lines] of Object.entries(cases)) {
  test(`${name} is reported as a violation`, () => {
    const run = check(makeRepo({ "ledger/ledger.cue": ledger(...lines) }));
    assert.equal(run.status, 1, run.stderr);
    assert.ok(violations(run).length >= 1);
    if (name === "an ID out of format") {
      for (const id of ["REQ-1", "REQ-000i"]) {
        assert.ok(violations(run).some((violation) => violation.rule === "REQ-gcs4" && violation.id === id), id);
      }
    }
  });
}

test("the same ledger without the mistake passes", () => {
  const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP) }));
  assertClean(run);
});

for (const field of ["paths", "kinds"]) {
  const value = field === "paths" ? "impl" : "product";
  test(`a ${field} prefix that git never prints is reported as a ledger shape violation`, () => {
    for (const prefix of ["", "/src/", "./src/", "src/../rules/", "src//a.ts", "src/*.ts", "src\\\\a.ts"]) {
      const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, `${field}: "${prefix}": "${value}"`) }));
      assert.equal(run.status, 1, `${prefix}: ${run.stderr}`);
      assert.ok(violations(run).some(({ rule, message }) => rule === "REQ-gcs4" && message.includes("パスの先頭")), run.lines.join("\n"));
    }
  });
}

test("prefixes with dots inside a name pass, and an unknown change kind does not", () => {
  const lines = ['paths: "ledger/": "contract"', 'paths: ".github/": "hard"', 'paths: "app/[id]/page..tsx": "impl"', 'kinds: "ledger/": "spec"'];
  assertClean(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, ...lines) })), "valid prefixes");
  assert.equal(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, 'kinds: "dev/": "development"') })).status, 1);
});

test("a category outside the list is reported as a ledger shape violation", () => {
  const categorized = REQ.replace(/}$/, ', category: "other"}');
  const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, categorized, GROUP) }));
  assert.equal(run.status, 1, run.stderr);
  assert.ok(violations(run).some((violation) => violation.rule === "REQ-gcs4"));
});

test("each of the four allowed categories passes", () => {
  for (const category of ["function", "interface", "quality", "constraint"]) {
    const categorized = REQ.replace(/}$/, `, category: "${category}"}`);
    const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, categorized, GROUP) }));
    assertClean(run, category);
  }
});

test("a Spec needs its own ID, a known mark, and the Issue that will decide it while undecided", () => {
  const legacy = 'legacy_spec_ids: ["REQ-0009"]';
  const run = (...lines: string[]) => check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, ...lines) }));
  for (const lines of [
    [spec("SPEC-0001", 'mark: "undecided", issue: 3')], [spec("SPEC-0001", 'mark: "may", serves: ["REQ-0001"]')],
    [spec("REQ-0009", 'mark: "may"'), legacy],
  ]) assertClean(run(...lines), lines.join("\n"));
  for (const lines of [
    [spec("SPEC-0001", 'mark: "undecided"')], [spec("SPEC-0001", 'mark: "free"')], [spec("SPEC-0001", 'mark: "may", serves: []')],
    [spec("SPEC-0001", 'mark: "may", serves: ["GOAL-0001"]')], [spec("REQ-0008", 'mark: "may"'), legacy],
  ]) {
    const result = run(...lines);
    assert.equal(result.status, 1, `${lines.join("\n")}\n${result.stderr}`);
    assert.ok(violations(result).some(({ rule }) => rule === "REQ-gcs4"), result.lines.join("\n"));
  }
});

const characteristic = (fields: string) =>
  `nodes: "CHAR-0001": {kind: "Characteristic", name: "n", scenario: "s", importance: "high", difficulty: "high", concerns: ["GOAL-0001"], ${fields}}`;

const badCharacteristics: Record<string, string> = {
  "a top characteristic without a rank": 'status: "top", checked_by: ["REQ-0001"]',
  "a top characteristic without checked_by": 'status: "top", rank: 1',
  "a top characteristic with an empty checked_by": 'status: "top", rank: 1, checked_by: []',
  "a guarded characteristic with a rank": 'status: "guarded", rank: 1, checked_by: ["REQ-0001"]',
  "a given-up characteristic with a rank": 'status: "given_up", rank: 1',
};
for (const [name, fields] of Object.entries(badCharacteristics)) {
  test(`${name} is reported as a ledger shape violation`, () => {
    const run = check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, characteristic(fields)) }));
    assert.equal(run.status, 1, run.stderr);
    assert.ok(violations(run).some((violation) => violation.rule === "REQ-gcs4" && violation.id === "CHAR-0001"));
  });
}

test("a characteristic whose fields match its status passes", () => {
  for (const fields of ['status: "top", rank: 1, checked_by: ["REQ-0001"]', 'status: "guarded"']) {
    assertClean(check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, characteristic(fields)) })), fields);
  }
});
