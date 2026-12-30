// REQ-nwaz: a reference to an ID that is not in the ledger is a violation,
// both inside the ledger and from the filenames of tests and rules.
// Test filenames are read from the user's acceptance/, rule filenames only from the kit's own rules/ (SPEC-xwdv).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, REQ, GROUP, assertClean, check, kitCopy, ledger, makeRepo, spec, violations, type Run } from "./run.ts";

/** The run has a REQ-nwaz violation that names the missing ID. */
function reportsMissing(run: Run, missing: string) {
  assert.equal(run.status, 1, run.stderr);
  const hits = violations(run).filter((v) => v.rule === "REQ-nwaz" && `${v.id} ${v.message}`.includes(missing));
  assert.ok(hits.length >= 1, `no REQ-nwaz violation names ${missing}:\n${run.lines.join("\n")}`);
}

const DEC = `nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"}`;

// Each case is a clean ledger plus one node whose reference points to a missing ID.
const inLedger: Record<string, { missing: string; lines: string[]; pending?: string }> = {
  "Req goal": {
    missing: "GOAL-zzzz",
    lines: [GOAL, REQ, GROUP, `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-zzzz", statement: "s", verify: "manual"}`],
  },
  "Group reqs": {
    missing: "REQ-zzzz",
    lines: [GOAL, REQ, `nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0001", "REQ-zzzz"]}`],
  },
  "pending marker": {
    missing: "REQ-zzzz",
    lines: [GOAL, REQ, GROUP],
    pending: `pending: "REQ-zzzz": true`,
  },
  "Spec serves": {
    missing: "REQ-zzzz",
    lines: [GOAL, REQ, GROUP, spec("SPEC-0001", 'mark: "may", serves: ["REQ-0001", "REQ-zzzz"]')],
  },
  "the statement of a Spec": {
    missing: "SPEC-zzzz",
    lines: [GOAL, REQ, GROUP, spec("SPEC-0001", 'mark: "may"', "REQ-0001 と SPEC-zzzz に従う")],
  },
  "Decision depends_on": {
    missing: "DEC-zzzz",
    lines: [
      GOAL, REQ, GROUP, DEC,
      `nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-zzzz"]}`,
    ],
  },
  "Decision supersedes": {
    missing: "DEC-zzzz",
    lines: [
      GOAL, REQ, GROUP, DEC,
      `nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", supersedes: ["DEC-zzzz"]}`,
    ],
  },
  "Goal after": {
    missing: "GOAL-zzzz",
    lines: [
      GOAL, REQ, GROUP,
      `nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-zzzz"], entry: "e"}`,
    ],
  },
  "Goal done_when": {
    missing: "REQ-zzzz",
    lines: [GOAL.replace("}", `, done_when: ["REQ-0001", "REQ-zzzz"]}`), REQ, GROUP],
  },
  "Goal confirmed": {
    missing: "REQ-zzzz",
    lines: [GOAL.replace("}", `, done_when: ["REQ-0001"], confirmed: ["REQ-zzzz"]}`), REQ, GROUP],
  },
  "Goal deferred_by": {
    missing: "DEC-zzzz",
    lines: [
      GOAL, REQ, GROUP,
      `nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e", deferred_by: "DEC-zzzz"}`,
    ],
  },
};

for (const [edge, c] of Object.entries(inLedger)) {
  test(`a missing ID in ${edge} is reported`, () => {
    const files: Record<string, string> = { "ledger/ledger.cue": ledger(...c.lines) };
    if (c.pending) files["ledger/pending/REQ-zzzz.cue"] = ledger(c.pending);
    reportsMissing(check(makeRepo(files)), c.missing);
  });
}

test("an acceptance test file named for a missing REQ is reported", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    "acceptance/REQ-zzzz.something.test.ts": "",
  });
  reportsMissing(check(repo), "REQ-zzzz");
});

test("in the kit's own repository, only rule files named for a missing REQ or SPEC are reported", (t) => {
  const kit = kitCopy(t);
  const missing = ["REQ-zzzz", "SPEC-zzzz"];
  for (const id of missing) writeFileSync(join(kit, `rules/${id}.something.rq`), "SELECT ?id ?message ?fix WHERE { FILTER(false) }\n");
  const run = spawnSync(process.execPath, ["src/main.ts", "check"], { cwd: kit, encoding: "utf8" });
  const found = run.stdout.trim().split("\n").slice(0, -1).map((line) => JSON.parse(line));
  assert.deepEqual(found.map(({ rule }) => rule), ["REQ-nwaz", "REQ-nwaz"], run.stderr);
  for (const id of missing) assert.ok(found.some(({ message }) => message.includes(id)), id);
});

test("references to IDs that exist pass, and files not named for a REQ are ignored", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, DEC),
    "acceptance/REQ-0001.something.test.ts": "",
    "acceptance/run.ts": "",
    "rules/REQ-0001.something.rq": "PREFIX : <urn:harness:>\nSELECT ?id ?message ?fix WHERE { FILTER(false) }\n",
  });
  assertClean(check(repo));
});
