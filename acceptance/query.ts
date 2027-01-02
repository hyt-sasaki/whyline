// Helpers for the `whyline query` acceptance tests: a small ledger whose impact sets are known, and a runner.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { KIT, ledger, makeRepo } from "../test-support/run.ts";
import type { Run } from "../test-support/run.ts";

const goal = (id: string, extra = "") => `nodes: "${id}": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"${extra}}`;
const req = (id: string, goalId: string) => `nodes: "${id}": {kind: "Req", goal: "${goalId}", statement: "s", verify: "manual"}`;
const dec = (id: string, extra = "") =>
  `nodes: "${id}": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"${extra}}`;

/**
 * GOAL-0001 has REQ-0001 and REQ-0004; GOAL-0002 comes after GOAL-0001 and has REQ-0002;
 * GOAL-0003 is deferred by DEC-000a and has REQ-0003; DEC-000b depends on DEC-000a and REQ-0001;
 * GROUP-0001 lists REQ-0004; REQ-0005 belongs to GOAL-0004, which nothing points to.
 * REQ-0001 has two acceptance tests, REQ-0004 has none.
 */
export function impactRepo(): string {
  return makeRepo({
    "ledger/goals.cue": ledger(
      goal("GOAL-0001"),
      `nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e"}`,
      goal("GOAL-0003", `, deferred_by: "DEC-000a"`),
      goal("GOAL-0004"),
    ),
    "ledger/specs.cue": ledger(
      req("REQ-0001", "GOAL-0001"), req("REQ-0002", "GOAL-0002"), req("REQ-0003", "GOAL-0003"),
      req("REQ-0004", "GOAL-0001"), req("REQ-0005", "GOAL-0004"),
      `nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0004"]}`,
    ),
    "ledger/decisions.cue": ledger(dec("DEC-000a"), dec("DEC-000b", `, depends_on: ["DEC-000a", "REQ-0001"]`)),
    "acceptance/REQ-0001.b.test.ts": "",
    "acceptance/REQ-0001.a.test.ts": "",
    "acceptance/REQ-0002.a.test.ts": "",
    "acceptance/REQ-00011.a.test.ts": "",
  });
}

/** Run `whyline query <args>` with the repository as the working directory. */
export function query(cwd: string, ...args: string[]): Run {
  const r = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "query", ...args], {
    cwd, env: process.env, encoding: "utf8", timeout: 60_000,
  });
  const lines = r.stdout.split("\n").filter((l) => l.trim() !== "");
  return { status: r.status, lines, stderr: r.stderr };
}

/** The REQ IDs of the impact output, in output order. */
export const reqs = (run: Run) => run.lines.map((l) => (JSON.parse(l) as { req: string }).req);
