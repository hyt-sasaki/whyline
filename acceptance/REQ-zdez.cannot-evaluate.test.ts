// REQ-zdez: when cue cannot run, cue vet fails without pointing at the ledger, the export fails,
// the git base cannot be read, CLI input is invalid, or ledger/ is missing,
// whyline returns "cannot evaluate" (REQ-fk92's exit code 2) and never passes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, KIT, REQ, SPEC, check, ledger, makeRepo, pathWithBrokenExport, pathWithCrashingVet, pathWithoutCue } from "./run.ts";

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

for (const { name, args, diagnostic } of [
  { name: "an unknown subcommand cannot be evaluated", args: ["unknown-command"], diagnostic: /^Usage: .*whyline check/m },
  { name: "check without a value for --base cannot be evaluated", args: ["check", "--base"], diagnostic: /^cannot evaluate: Usage: whyline check/m },
]) {
  test(name, () => {
    const run = spawnSync(process.execPath, [join(KIT, "src/main.ts"), ...args], {
      cwd: makeRepo(clean),
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.ifError(run.error);
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, diagnostic);
    assert.doesNotMatch(run.stdout, /"verdict"\s*:\s*"violation"/);
  });
}

test("a valid git repository without ledger cannot be evaluated", () => {
  const run = check(makeRepo({ "README.md": "No ledger in this repository.\n" }));
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /^cannot evaluate: ledger\/ が見つかりません/m);
  assert.ok(!run.lines.some((line) => /"verdict"\s*:\s*"violation"/.test(line)), "no violation lines");
});
