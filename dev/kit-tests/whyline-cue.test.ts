import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { GOAL, REQ, GROUP, assertClean, check, ledger, makeRepo, pendingMarker } from "../../test-support/run.ts";

function implementation(t: TestContext, requirements: string[] = []) {
  const marker = "ledger/pending/REQ-0001.cue";
  const cwd = makeRepo({
    "ledger/project.cue": ledger(GOAL, REQ, GROUP, 'paths: {"ledger/": "contract", "src/": "impl"}', ...requirements),
    [marker]: pendingMarker("REQ-0001"),
    "src/work.ts": "",
  });
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  // Both the initial export and the one with the committed change must fit.
  rmSync(join(cwd, marker));
  writeFileSync(join(cwd, "src/work.ts"), "// implemented\n");
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qam", "implement"], { cwd });
  return cwd;
}

test("whyline check finishes with 2,500 extra requirements and more than 1 MiB of JSON-LD", (t) => {
  const statement = "x".repeat(440);
  const requirements = Array.from({ length: 2500 }, (_, i) =>
    `nodes: "REQ-${1000 + i}": {kind: "Req", goal: "GOAL-0001", statement: "${statement}", verify: "manual"}`);
  assertClean(check(implementation(t, requirements)));
});

test("whyline check exits 2 if only the pending marker export is interrupted", (t) => {
  const cwd = implementation(t);
  assertClean(check(cwd));
  writeFileSync(join(cwd, "cue"), `#!/bin/sh
if [ "$1" = export ] && [ "$2" = cue: ]; then
  cat >/dev/null
  kill -TERM "$$"
fi
PATH="\${PATH#*:}" exec cue "$@"
`, { mode: 0o755 });
  const run = check(cwd, { PATH: cwd + delimiter + process.env.PATH });
  assert.equal(run.status, 2, run.stderr + run.lines.join("\n"));
  assert.match(run.stderr, /SIGTERM/);
  assert.deepEqual(run.lines, []);
});
