import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { markdown, normalize } from "./output-diff.ts";

test("output:diff ignores only the scratch path and elapsed time and distinguishes a missing run", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-report-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = (side: string, elapsedMs: number, violations: number) => ({
    code: 1,
    stdout: normalize(`shared\n${JSON.stringify({ violations, elapsedMs })}\n`, side),
    stderr: normalize(`${side}/ledger/project.cue:2:32\n`, side),
  });
  const before = result("/tmp/left", 100, 6);
  const after = result("/tmp/right", 200, 6);
  const equal = { name: "same", before, after };
  const unchanged = markdown(dir, [equal]);
  assert.match(unchanged, /違いなし/);
  assert.match(unchanged, /1/);

  const missing = { name: "unavailable", before, after: { unavailable: "SIGTERM" } };
  assert.doesNotMatch(markdown(dir, [missing]), /違いなし/);
  const report = markdown(dir, [
    equal,
    { name: "unknown-field", before, after: result("/tmp/right", 200, 5) },
    { name: "diagnostic", before, after: { ...after, stderr: normalize("/tmp/other:3:42 (5ms)\n", "/tmp/right") } },
    { name: "exit-only", before, after: { ...after, code: 2 } },
    missing,
  ]);
  for (const value of ["unknown-field", '"violations":6', '"violations":5', "diagnostic",
    "project.cue:2:32", "/tmp/other:3:42 (5ms)", "exit-only", "unavailable", "比べられない"]) {
    assert.ok(report.includes(value), value);
  }
  assert.doesNotMatch(report, /same|shared|違いなし|\/tmp\/(left|right)/);
});
