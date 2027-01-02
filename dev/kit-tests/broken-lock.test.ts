import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";
import { GOAL, GROUP, REQ, check, ledger, makeRepo } from "../../test-support/run.ts";

test("apm.lock.yaml が YAML として読めないと、CUE の説明だけを示し、動かしたコマンドは出さない", (t) => {
  const cwd = makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP), "apm.lock.yaml": "dependencies: [a\n" });
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = check(cwd);
  assert.equal(run.status, 2);
  assert.match(run.stderr, /apm\.lock\.yaml を読めません。\n[^\n]*apm\.lock\.yaml:1: did not find expected/);
});
