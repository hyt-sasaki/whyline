// REQ-nwaz: a reference to an ID that is not in the ledger is a violation,
// both inside the ledger and from the filenames of tests and rules.
// Filenames are read from the product repository's acceptance/ and rules/ (the working directory).
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, GROUP, assertClean, check, ledger, makeRepo, spec, violations, type Run } from "./run.ts";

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
    lines: [GOAL, REQ, GROUP, `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-zzzz", statement: "s", verify: "rule"}`],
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

test("a rule file named for a missing REQ is reported", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    // A valid rule that finds nothing, in case the product's rules are also run.
    "rules/REQ-zzzz.something.rq": "PREFIX : <urn:harness:>\nSELECT ?id ?message ?fix WHERE { FILTER(false) }\n",
  });
  reportsMissing(check(repo), "REQ-zzzz");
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
