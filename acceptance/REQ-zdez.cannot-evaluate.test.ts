// REQ-zdez: when cue cannot run, cue vet fails without pointing at the ledger, the export fails,
// or the git base cannot be read,
// check returns "cannot evaluate" (REQ-fk92's exit code 2) and never passes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, SPEC, check, ledger, makeRepo, pathWithBrokenExport, pathWithCrashingVet, pathWithoutCue } from "./run.ts";

const clean = { "ledger/ledger.cue": ledger(GOAL, REQ, SPEC) };

test("cue cannot run", () => {
  const run = check(makeRepo(clean), { PATH: pathWithoutCue() });
  assert.equal(run.status, 2, run.stderr);
});

test("cue vet fails without pointing at the ledger (internal error)", () => {
  const run = check(makeRepo(clean), { PATH: pathWithCrashingVet() });
  assert.equal(run.status, 2, run.stderr);
  assert.ok(!run.lines.some((l) => l.includes('"verdict"')), "no violation lines");
});

test("cue export fails", () => {
  const run = check(makeRepo(clean), { PATH: pathWithBrokenExport() });
  assert.equal(run.status, 2, run.stderr);
});

test("the git base cannot be read (not a git repository)", () => {
  const run = check(makeRepo(clean, { git: false }));
  assert.equal(run.status, 2, run.stderr);
});
