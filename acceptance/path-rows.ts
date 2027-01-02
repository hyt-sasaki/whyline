// Helpers for the acceptance tests about rows of ledger/paths.cue (SPEC-y9eb, REQ-695g, SPEC-c8zs):
// a small product whose table is written as an object, and one change on top of it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import type { TestContext } from "node:test";
import { GOAL, REQ, GROUP, ledger, makeRepo } from "../test-support/run.ts";
import { commit, type Edits } from "../test-support/commit.ts";
import { whyline } from "./route.ts";

export const TABLE = "ledger/paths.cue";
export type Rows = Record<string, string>;
export const ROWS: Rows = {
  "ledger/": "contract", "ledger/paths.cue": "check", "acceptance/": "contract", "rules/": "check", "mise.toml": "hard", "src/": "impl", "docs/": "free",
};
/** The table as a file. A row that is null is left out. */
export function table(changes: Record<string, string | null> = {}, kinds: Rows = {}): string {
  const rows = Object.entries({ ...ROWS, ...changes }).filter(([, value]) => value !== null);
  return ledger(...rows.map(([prefix, value]) => `paths: "${prefix}": "${value}"`),
    ...Object.entries(kinds).map(([prefix, value]) => `kinds: "${prefix}": "${value}"`));
}

export function repo(t: TestContext, extra: Record<string, string> = {}) {
  const dir = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP), [TABLE]: table(), "mise.toml": "\n",
    "acceptance/helper.ts": "\n", "rules/x.rq": "\n", "src/a.ts": "\n", "docs/note.md": "\n", ...extra,
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  return {
    dir, git,
    commit: (edits: Edits) => commit(dir, edits),
    /** main takes what is on this branch. */
    land: () => { git("update-ref", "refs/remotes/origin/main", "HEAD"); },
    check: () => whyline(dir, "check"),
    route: async () => {
      const run = await whyline(dir, "route");
      assert.equal(run.status, 0, run.stderr);
      return JSON.parse(run.lines[0]) as { route: string; reasons: string[]; reads: Record<"diff" | "summary" | "drift", string[]> };
    },
  };
}
