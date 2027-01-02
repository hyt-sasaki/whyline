// REQ-nwaz: a reference to an ID that is not in the ledger is a violation,
// both inside the ledger and from the filenames of acceptance tests.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, GROUP, assertClean, check, ledger, makeRepo, spec, violations, type Run } from "../test-support/run.ts";

/** The run has a REQ-nwaz violation that names the missing ID. */
function reportsMissing(run: Run, missing: string) {
  assert.equal(run.status, 1, run.stderr);
  const hits = violations(run).filter((v) => v.rule === "REQ-nwaz" && `${v.id} ${v.message}`.includes(missing));
  assert.ok(hits.length >= 1, `no REQ-nwaz violation names ${missing}:\n${run.lines.join("\n")}`);
}

const DEC = `nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"}`;

// Each case is a clean ledger plus one node whose reference points to a missing ID.
const inLedger: Record<string, { missing: string; lines: string[]; pending?: string }> = {
  "Req の goal": {
    missing: "GOAL-zzzz",
    lines: [GOAL, REQ, GROUP, `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-zzzz", statement: "s", verify: "test"}`],
  },
  "Group の reqs": {
    missing: "REQ-zzzz",
    lines: [GOAL, REQ, `nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0001", "REQ-zzzz"]}`],
  },
  "実装待ちの印": {
    missing: "REQ-zzzz",
    lines: [GOAL, REQ, GROUP],
    pending: `pending: "REQ-zzzz": true`,
  },
  "Spec の serves": {
    missing: "REQ-zzzz",
    lines: [GOAL, REQ, GROUP, spec("SPEC-0001", 'mark: "may", serves: ["REQ-0001", "REQ-zzzz"]')],
  },
  "Spec の statement": {
    missing: "SPEC-zzzz",
    lines: [GOAL, REQ, GROUP, spec("SPEC-0001", 'mark: "may"', "REQ-0001 と SPEC-zzzz に従う")],
  },
  "Decision の depends_on": {
    missing: "DEC-zzzz",
    lines: [
      GOAL, REQ, GROUP, DEC,
      `nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-zzzz"]}`,
    ],
  },
  "Decision の supersedes": {
    missing: "DEC-zzzz",
    lines: [
      GOAL, REQ, GROUP, DEC,
      `nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", supersedes: ["DEC-zzzz"]}`,
    ],
  },
  "Goal の after": {
    missing: "GOAL-zzzz",
    lines: [
      GOAL, REQ, GROUP,
      `nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-zzzz"], entry: "e"}`,
    ],
  },
  "Goal の done_when": {
    missing: "REQ-zzzz",
    lines: [GOAL.replace("}", `, done_when: ["REQ-0001", "REQ-zzzz"]}`), REQ, GROUP],
  },
  "Goal の confirmed": {
    missing: "REQ-zzzz",
    lines: [GOAL.replace("}", `, done_when: ["REQ-0001"], confirmed: ["REQ-zzzz"]}`), REQ, GROUP],
  },
  "Goal の deferred_by": {
    missing: "DEC-zzzz",
    lines: [
      GOAL, REQ, GROUP,
      `nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e", deferred_by: "DEC-zzzz"}`,
    ],
  },
};

for (const [edge, c] of Object.entries(inLedger)) {
  test(`${edge} に存在しない ID を書くと、違反になる`, () => {
    const files: Record<string, string> = { "ledger/ledger.cue": ledger(...c.lines) };
    if (c.pending) files["ledger/pending/REQ-zzzz.cue"] = ledger(c.pending);
    reportsMissing(check(makeRepo(files)), c.missing);
  });
}

test("受け入れテストのファイル名に存在しない REQ を書くと、違反になる", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    "acceptance/REQ-zzzz.something.test.ts": "",
  });
  reportsMissing(check(repo), "REQ-zzzz");
});

test("存在する ID だけを参照していれば通り、名前に REQ のないファイルは調べない", () => {
  const repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, DEC),
    "acceptance/REQ-0001.something.test.ts": "",
    "acceptance/run.ts": "",
    "rules/REQ-0001.something.rq": "PREFIX : <urn:harness:>\nSELECT ?id ?message ?fix WHERE { FILTER(false) }\n",
  });
  assertClean(check(repo));
});
