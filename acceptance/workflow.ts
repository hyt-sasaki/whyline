// Reads the pull request workflow that `whyline init` places.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export const WORKFLOW = ".github/workflows/check.yml";

export type Step = { run?: string; uses?: string; with?: Record<string, unknown>; [key: string]: unknown };
export type Job = { steps: Step[]; [key: string]: unknown };

/** The workflow as data, with its only job. CUE is already required to run whyline, so it also reads the YAML. */
export function checkWorkflow(dir: string): { workflow: Record<string, unknown>; job: Job; steps: Step[] } {
  assert.ok(existsSync(join(dir, WORKFLOW)), `whyline init should place ${WORKFLOW}`);
  const workflow = JSON.parse(execFileSync("cue", ["export", "--out", "json", WORKFLOW], { cwd: dir, encoding: "utf8", timeout: 15_000 })) as { jobs: Record<string, Job> };
  const jobs = Object.values(workflow.jobs);
  assert.equal(jobs.length, 1, "one job runs the check");
  return { workflow, job: jobs[0], steps: jobs[0].steps };
}
