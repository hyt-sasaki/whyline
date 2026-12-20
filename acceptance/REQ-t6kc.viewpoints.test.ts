// REQ-t6kc: a viewpoint file named VIEW-xxxx.<name>.md under .apm/skills/design-viewpoints/viewpoints/
// becomes a node from its filename alone, so a reference to it is not dangling (REQ-nwaz).
// Without the file, the same reference is a REQ-nwaz violation.
// One test on purpose: while REQ-t6kc is pending, every pending test must fail, and the
// "missing file" cases alone already fail today because no VIEW node is ever extracted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, SPEC, check, ledger, makeRepo, violations, type Run } from "./run.ts";

const VIEWS = ".apm/skills/design-viewpoints/viewpoints";
const DEC = `nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["VIEW-0001"]}`;
const repo = (files: Record<string, string>) => check(makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, SPEC, DEC), ...files }));
const dangling = (run: Run) =>
  violations(run).some((v) => v.rule === "REQ-nwaz" && `${v.id} ${v.message}`.includes("VIEW-0001"));

test("a reference to a viewpoint is satisfied by its file, and only by its file", () => {
  // The content is not read.
  const present = repo({ [`${VIEWS}/VIEW-0001.coupling.md`]: "not parsed\n" });
  assert.equal(present.status, 0, `${present.stderr}\n${present.lines.join("\n")}`);

  // Another ID, another folder, or a file not named for a VIEW does not satisfy it.
  for (const path of [`${VIEWS}/VIEW-0002.other.md`, ".apm/skills/other/VIEW-0001.coupling.md", `${VIEWS}/README.md`]) {
    const run = repo({ [path]: "" });
    assert.equal(run.status, 1, `${path}: ${run.stderr}`);
    assert.ok(dangling(run), `${path}: no REQ-nwaz violation names VIEW-0001:\n${run.lines.join("\n")}`);
  }
});
