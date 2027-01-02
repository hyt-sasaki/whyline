// SPEC-y9eb: whyline guard counts ledger/paths.cue on neither side. Which rows changed is for whyline check to say:
// otherwise an agent is stopped before it can put a row and its files in one change.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { KIT } from "../test-support/run.ts";
import { TABLE, repo, table } from "./path-rows.ts";

test("ledger/paths.cue は、実装側を変えたあとでも編集でき、編集しても、どちらの側を変えたことにもならない", (t) => {
  const denied = (dir: string, path: string) => {
    const r = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "guard"], {
      cwd: dir, encoding: "utf8", timeout: 60_000,
      input: JSON.stringify({ cwd: dir, hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: join(dir, path), content: "x" } }),
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout !== "";
  };
  const impl = repo(t);
  impl.commit({ "src/a.ts": "2\n" });
  assert.equal(denied(impl.dir, TABLE), false, "the table, after the implementation");
  assert.equal(denied(impl.dir, "ledger/ledger.cue"), true, "the rest of the ledger is still check side");

  const rows = repo(t);
  rows.commit({ [TABLE]: table({ "packages/": "impl" }) });
  assert.equal(denied(rows.dir, "packages/a.ts"), false, "the implementation, after the table");
  assert.equal(denied(rows.dir, "rules/x.rq"), false, "a rule, after the table");
});
