// REQ-w6k2: compare all bytes and the exit status; the runner must not normalize them.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { GOAL, KIT, SPEC, ledger, makeRepo } from "./run.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trimEnd();

function checkRaw(repo: string, env: NodeJS.ProcessEnv = process.env) {
  const run = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "check", "--base", "HEAD"], {
    cwd: repo, env, timeout: 30_000,
  });
  assert.ifError(run.error);
  return { stdout: run.stdout, stderr: run.stderr, status: run.status };
}

const req = (id: string, goal = "GOAL-0001") =>
  `nodes: "${id}": {kind: "Req", goal: "${goal}", statement: "s", verify: "manual"}`;

for (const withViolations of [false, true]) {
  test(`check's raw output survives copying, reverse file creation and locale changes (${withViolations ? "violations" : "no violations"})`, (t) => {
    const files = {
      "ledger/goals.cue": ledger(GOAL),
      "ledger/specs.cue": ledger(SPEC),
      "ledger/reqs.cue": ledger(req("REQ-0001")),
      ...(withViolations ? {
        "ledger/first.cue": ledger(req("REQ-0003", "GOAL-0003")),
        "ledger/second.cue": ledger(req("REQ-0002", "GOAL-0002")),
      } : {}),
    };
    const source = makeRepo(files);
    const scratch = mkdtempSync(join(tmpdir(), "whyline-repro-"));
    t.after(() => {
      rmSync(source, { recursive: true, force: true });
      rmSync(scratch, { recursive: true, force: true });
    });
    const copy = join(scratch, "copy");
    git(scratch, "clone", "-q", "--no-checkout", "--", source, copy);
    git(copy, "read-tree", "HEAD");
    for (const [name, body] of Object.entries(files).reverse()) {
      mkdirSync(dirname(join(copy, name)), { recursive: true });
      writeFileSync(join(copy, name), body);
    }
    assert.equal(git(source, "rev-parse", "HEAD"), git(copy, "rev-parse", "HEAD"));
    const clean = (repo: string) => assert.equal(git(repo, "status", "--porcelain"), "");

    const baseline = checkRaw(source, { ...process.env, TZ: "UTC", LANG: "C" });
    assert.equal(baseline.status, withViolations ? 1 : 0);
    assert.equal(baseline.stderr.length, 0);
    assert.deepEqual(checkRaw(source, { ...process.env, TZ: "UTC", LANG: "C" }), baseline);
    assert.deepEqual(checkRaw(copy, { ...process.env, TZ: "Asia/Tokyo", LANG: "ja_JP.UTF-8" }), baseline);
    clean(source);
    clean(copy);
  });
}

test("check only suppresses the expected permission warning, not other SecurityWarnings", (t) => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, SPEC, req("REQ-0001")),
  });
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const preload = encodeURIComponent('if (process.argv[1]?.endsWith("/tools/check.ts")) process.emitWarning("keep this warning", { type: "SecurityWarning", code: "WHYLINE_WARNING" });');
  const run = checkRaw(repo, { ...process.env, NODE_OPTIONS: `--import=data:text/javascript,${preload}` });
  assert.equal(run.status, 0, run.stderr.toString() + run.stdout.toString());
  assert.match(run.stderr.toString(), /\[WHYLINE_WARNING\] SecurityWarning: keep this warning/);
  assert.doesNotMatch(run.stderr.toString(), /PERM0002/);
});

test("the check implementation does not read a clock or random numbers", () => {
  const forbidden = /\b(?:Date\s*\.\s*now\s*\(|new\s+Date\s*\(|Math\s*\.\s*random\s*\(|performance\s*\.\s*now\s*\()/;
  for (const folder of ["src/kernel", "src/tools"]) {
    for (const name of readdirSync(join(KIT, folder), { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts"))) {
      assert.doesNotMatch(readFileSync(join(KIT, folder, name), "utf8"), forbidden, join(folder, name));
    }
  }
});
