// REQ-x7kd: the hook that runs after an edit answers within 2 seconds.
// Not a *.test.ts: `whyline test` runs many files at once, and that load alone can stretch the hook past the limit.
// `mise run check:ci` runs this file by itself, after its other checks.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { AGENTS, hooksFor, runHook } from "./edit-hook.ts";
import { kitCopy } from "./run.ts";

const LIMIT_MS = 2000;

test("the PostToolUse hooks answer within the limit after an edit", (t) => {
  const kit = kitCopy(t);
  for (const { settings, edits: [tool] } of AGENTS) {
    const [command] = hooksFor(settings, tool);
    assert.ok(command, `${settings} should have a PostToolUse hook for ${tool}`);
    const times = [1, 2, 3].map(() => {
      const started = performance.now();
      assert.deepEqual(runHook(kit, command, tool, "ledger/broken.cue"), { status: 0, stdout: "", stderr: "" }, tool);
      return performance.now() - started;
    });
    const best = Math.min(...times);
    assert.ok(best <= LIMIT_MS, `${tool} took ${best.toFixed(0)} ms at best. フックが呼ぶ whyline check を速くしてください。上限を上げないでください。`);
  }
});
