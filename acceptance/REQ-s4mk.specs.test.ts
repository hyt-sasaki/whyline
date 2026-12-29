// REQ-s4mk: a specification (SPEC) is verified the way a requirement is: by the files named for it, by its pending marker
// and in the list of what a change affects. Its shape is REQ-gcs4, and references to it are REQ-nwaz.
// One test on purpose: while REQ-s4mk is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, assertClean, check, ledger, makeRepo, pendingMarker, runTests, spec, violations } from "./run.ts";
import { query } from "./query.ts";
import { commit } from "./route.ts";

const TREQ = `nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`;
const TEST = "acceptance/SPEC-0001.behaviour.test.ts";
const MARKER = "ledger/pending/SPEC-0001.cue";
const passing = `import { test } from "node:test";\ntest("passes", () => {});\n`;
const failing = `import { test } from "node:test";\ntest("fails", () => { throw new Error("x"); });\n`;

test("SPEC のテスト、規則、実装待ちの印を、REQ と同じに扱う", () => {
  const files = { "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, TREQ, spec("SPEC-0001", 'serves: ["REQ-0002"]')) };

  // A test for the SPEC is needed, and is enough: the REQ it serves needs none of its own.
  const missing = violations(check(makeRepo(files)));
  assert.deepEqual(missing.map(({ rule, id }) => [rule, id]), [["REQ-f8py", "SPEC-0001"]]);
  assertClean(check(makeRepo({ ...files, [TEST]: passing })), "a test named for the SPEC");
  const rule = files["ledger/ledger.cue"].replace('verify: "test", serves', 'verify: "rule", serves');
  const nothing = "SELECT ?id ?message ?fix WHERE { FILTER(false) }\n";
  assertClean(check(makeRepo({ "ledger/ledger.cue": rule, "rules/SPEC-0001.shape.rq": nothing })), "a rule named for the SPEC");
  // A file named for a SPEC that is not in the ledger is a dangling reference.
  const stray = violations(check(makeRepo({ ...files, [TEST]: passing, "acceptance/SPEC-zzzz.x.test.ts": passing })));
  assert.ok(stray.some(({ rule, message }) => rule === "REQ-nwaz" && message.includes("SPEC-zzzz")), JSON.stringify(stray));

  // A pending SPEC's test must fail. Without the marker it must pass.
  const run = (body: string, pending: boolean) =>
    runTests(makeRepo({ ...files, [TEST]: body, ...(pending ? { [MARKER]: pendingMarker("SPEC-0001") } : {}) }));
  assert.equal(run(failing, true).status, 0);
  assert.ok(violations(run(passing, true)).some(({ rule, id }) => rule === "REQ-8nye" && id === "SPEC-0001"));
  assert.equal(run(failing, false).status, 1);
  assert.equal(run(passing, false).status, 0);

  // The implementation may remove the marker in the same change, as for a REQ.
  const dir = makeRepo({
    ...files, [TEST]: passing, [MARKER]: pendingMarker("SPEC-0001"), "src/a.ts": "",
    "ledger/paths.cue": ledger('paths: {"ledger/": "contract", "acceptance/": "contract", "src/": "impl"}'),
  });
  commit(dir, { [MARKER]: null, "src/a.ts": "export {};\n" });
  assertClean(check(dir), "removing the marker with the implementation");

  // What a change affects includes the SPEC and its tests.
  for (const from of ["GOAL-0001", "SPEC-0001"]) {
    const result = query(makeRepo({ ...files, [TEST]: passing }), "impact", from);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.lines.includes(JSON.stringify({ req: "SPEC-0001", tests: [TEST] })), result.lines.join("\n"));
  }
});
