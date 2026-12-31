// Helper for SPEC-m8kt and SPEC-r5ye: is GOAL-0001 finished? `query roadmap` answers while it is active, `check` once it is done.
import assert from "node:assert/strict";
import { query } from "./query.ts";
import { check, ledger, makeRepo, pendingMarker, violations } from "./run.ts";

type Case = { lines: string[]; confirmed?: string[]; pending?: string };

/** GOAL-0001 is done when REQ-0001 holds. GOAL-0002 is another active GOAL. */
export function completion({ lines, confirmed = [], pending }: Case): { finished: boolean; found: string[]; fix: string } {
  const repo = (status: string) => makeRepo({
    "ledger/ledger.cue": ledger(
      `nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "${status}", metric: "m", budget: "b", done_when: ["REQ-0001"], confirmed: ${JSON.stringify(confirmed)}}`,
      `nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}`,
      `nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`,
      ...lines,
    ),
    "acceptance/REQ-0001.a.test.ts": "", "acceptance/SPEC-0001.a.test.ts": "",
    ...(pending ? { [`ledger/pending/${pending}.cue`]: pendingMarker(pending) } : {}),
  });
  const active = repo("active");
  assert.deepEqual(violations(check(active)), [], "an active GOAL is never a violation");
  const roadmap = query(active, "roadmap");
  assert.equal(roadmap.status, 0, roadmap.stderr);
  const done = violations(check(repo("done")));
  return {
    finished: roadmap.lines.includes(JSON.stringify({ next: "finish", id: "GOAL-0001" })),
    found: done.map(({ rule, id }) => `${rule} ${id}`), fix: done.map(({ fix }) => fix).join("\n"),
  };
}

export const FINISHED = { finished: true, found: [] };
export const UNFINISHED = { finished: false, found: ["SPEC-7hcx GOAL-0001"] };
