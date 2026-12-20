// REQ-8nye: tests and rules come in before the implementation.
// While a REQ has a pending marker (ledger/pending/<REQ>.cue), its violations are reported as pending and do not count;
// once the marker is removed they count. Markers work per REQ.
// Pending acceptance tests are still type-checked and run, and must fail: a pending test that passes is a violation.
// `whyline check` handles the ledger and rules; `whyline test` runs the acceptance tests. CI and local call the same commands.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";
import { GOAL, REQ, SPEC, check, ledger, makeRepo, pendingMarker, runTests, violations, type Run } from "./run.ts";

// A violation needs a REQ whose rule exists in the kit. REQ-nwaz (dangling references) is used:
// the product ledger names it, and a Spec points to a missing REQ so that the rule fires.
// Its GOAL is planned, so the REQ itself needs no rule file in the product repository.
const PLANNED = `nodes: "GOAL-0002": {kind: "Goal", title: "g2", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e"}`;
const NWAZ = `nodes: "REQ-nwaz": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "rule"}`;
const DANGLING = `nodes: "SPEC-0002": {kind: "Spec", title: "s", reqs: ["REQ-zzzz"]}`;
const base = ledger(GOAL, PLANNED, REQ, NWAZ, SPEC, DANGLING);

const lines = (run: Run) => run.lines.map((l) => JSON.parse(l) as Record<string, unknown>);
const summary = (run: Run) => lines(run).at(-1) as { rules: number; violations: number };

test("a pending REQ's violation is reported as pending and the check passes", () => {
  const run = check(makeRepo({ "ledger/ledger.cue": base, "ledger/pending/REQ-nwaz.cue": pendingMarker("REQ-nwaz") }));
  assert.equal(run.status, 0, `${run.stderr}\n${run.lines.join("\n")}`);
  const pending = lines(run).filter((l) => l.rule === "REQ-nwaz");
  assert.ok(pending.length >= 1, `the pending violation is still shown:\n${run.lines.join("\n")}`);
  for (const l of pending) assert.equal(l.verdict, "pending");
  assert.equal(summary(run).violations, 0);
});

test("without the marker the same violation counts and the check fails", () => {
  const run = check(makeRepo({ "ledger/ledger.cue": base }));
  assert.equal(run.status, 1, run.stderr);
  assert.ok(violations(run).some((v) => v.rule === "REQ-nwaz" && v.verdict === "violation"), run.lines.join("\n"));
});

test("a marker covers only its own REQ", () => {
  // REQ-0002 is a test REQ of the active GOAL with no acceptance test: a REQ-f8py violation that the REQ-nwaz marker must not hide.
  const unverified = `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`;
  const run = check(makeRepo({
    "ledger/ledger.cue": ledger(GOAL, PLANNED, REQ, NWAZ, SPEC, DANGLING, unverified),
    "ledger/pending/REQ-nwaz.cue": pendingMarker("REQ-nwaz"),
  }));
  assert.equal(run.status, 1, run.stderr);
  assert.ok(violations(run).some((v) => v.rule === "REQ-f8py" && v.id === "REQ-0002" && v.verdict === "violation"), run.lines.join("\n"));
});

// ---- acceptance tests under `whyline test` ----

const TREQ = `nodes: "REQ-0003": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`;
const passing = `import { test } from "node:test";\ntest("passes", () => {});\n`;
const failing = `import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("fails", () => { assert.equal(1, 2); });\n`;
// Fails when run, and also has a type error that only a type check finds.
const typeError = `import assert from "node:assert/strict";\nimport { test } from "node:test";\nconst n: number = "not a number";\ntest("fails", () => { assert.equal(n, 2); });\n`;

const repoWith = (body: string, pending: boolean) => makeRepo({
  "ledger/ledger.cue": ledger(GOAL, REQ, SPEC, TREQ),
  "acceptance/REQ-0003.behaviour.test.ts": body,
  ...(pending ? { "ledger/pending/REQ-0003.cue": pendingMarker("REQ-0003") } : {}),
});

test("a pending test that fails is expected and passes", () => {
  const run = runTests(repoWith(failing, true));
  assert.equal(run.status, 0, `${run.stderr}\n${run.lines.join("\n")}`);
});

test("a pending test that passes is a REQ-8nye violation", () => {
  const run = runTests(repoWith(passing, true));
  assert.equal(run.status, 1, run.stderr);
  assert.ok(violations(run).some((v) => v.rule === "REQ-8nye" && v.id === "REQ-0003" && v.verdict === "violation"), run.lines.join("\n"));
});

test("a pending test is still type-checked: a type error is a violation, not an expected failure", () => {
  const run = runTests(repoWith(typeError, true));
  assert.equal(run.status, 1, run.stderr);
  assert.ok(violations(run).some((v) => v.id === "REQ-0003"), run.lines.join("\n"));
});

test("without the marker a failing test fails and a passing test passes", () => {
  const fail = runTests(repoWith(failing, false));
  assert.equal(fail.status, 1, fail.stderr);
  assert.ok(violations(fail).some((v) => v.id === "REQ-0003"), fail.lines.join("\n"));
  const pass = runTests(repoWith(passing, false));
  assert.equal(pass.status, 0, `${pass.stderr}\n${pass.lines.join("\n")}`);
});

test("a nested acceptance test counts as REQ coverage and is executed", (t) => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, SPEC, TREQ),
    "acceptance/nested/REQ-0003.behaviour.test.ts": failing,
  });
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  const checked = check(repo);
  assert.equal(checked.status, 0, checked.stderr + checked.lines.join("\n"));
  assert.equal(summary(checked).violations, 0);

  const tested = runTests(repo);
  assert.equal(tested.status, 1, tested.stderr + tested.lines.join("\n"));
  assert.ok(violations(tested).some((row) => row.rule === "REQ-8nye" && row.id === "REQ-0003"), tested.lines.join("\n"));
});
