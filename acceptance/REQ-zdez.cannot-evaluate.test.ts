// REQ-zdez: when cue cannot run, cue vet fails without pointing at the ledger, the export fails,
// the git base cannot be read, CLI input is invalid, ledger/ is missing,
// a rule omits a required field, or the check process is stopped by a signal,
// whyline returns "cannot evaluate" (REQ-fk92's exit code 2) and never passes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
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

test("whyline init with wrong arguments cannot be evaluated and writes nothing", () => {
  // A module is one directory right under src/.
  for (const args of [["unknown"], ["area"], ["area", ""], ["area", "."], ["area", ".."], ["area", "../outside"], ["area", "a/b"], ["area", "/abs"], ["area", "a", "b"]]) {
    const cwd = makeRepo({ "src/main.ts": "\n" });
    const run = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "init", ...args], { cwd, encoding: "utf8", timeout: 60_000 });
    const label = `init ${JSON.stringify(args)}`;
    assert.equal(run.status, 2, `${label}\n${run.stderr}`);
    assert.notEqual(run.stderr.trim(), "", label);
    const status = spawnSync("git", ["status", "--porcelain", "--ignored"], { cwd, encoding: "utf8" });
    assert.equal(status.stdout, "", label);
  }
});

test("a valid git repository without ledger cannot be evaluated", () => {
  const run = check(makeRepo({ "README.md": "No ledger in this repository.\n" }));
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /^cannot evaluate: ledger\/ が見つかりません/m);
  assert.ok(!run.lines.some((line) => /"verdict"\s*:\s*"violation"/.test(line)), "no violation lines");
});

test("a rule that omits ?message cannot be evaluated", (t) => {
  // The CLI reads rules from its own kit, not from the product repository.
  const kit = realpathSync(mkdtempSync(join(tmpdir(), "whyline-kit-")));
  t.after(() => rmSync(kit, { recursive: true, force: true }));
  cpSync(join(KIT, "src"), join(kit, "src"), { recursive: true });
  mkdirSync(join(kit, "ledger"));
  cpSync(join(KIT, "ledger/schema.cue"), join(kit, "ledger/schema.cue"));
  cpSync(join(KIT, "node_modules/oxigraph"), join(kit, "node_modules/oxigraph"), { recursive: true });
  mkdirSync(join(kit, "rules"));
  writeFileSync(join(kit, "rules/REQ-0001.missing-message.rq"),
    'SELECT ?id ?fix WHERE { VALUES (?id ?fix) { ("REQ-0001" "repair") } }\n');
  const run = check(makeRepo(clean), {}, kit);
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /^cannot evaluate: REQ-0001: missing \?message$/m);
  assert.ok(!run.lines.some((line) => /"verdict"\s*:\s*"violation"/.test(line)), "no violation lines");
});

test("a check process stopped by SIGKILL cannot be evaluated", (t) => {
  const bin = mkdtempSync(join(tmpdir(), "whyline-bin-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  // The fake cue is only on this run's PATH; its parent is the disposable check subprocess.
  writeFileSync(join(bin, "cue"), '#!/bin/sh\nkill -KILL "$PPID"\n', { mode: 0o755 });
  const run = check(makeRepo(clean), { PATH: [bin, process.env.PATH ?? ""].join(delimiter) });
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /^cannot evaluate: SIGKILL$/m);
  assert.ok(!run.lines.some((line) => /"verdict"\s*:\s*"violation"/.test(line)), "no violation lines");
});
