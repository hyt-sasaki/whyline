// REQ-wfs3: every rule needs one passing and one failing fixture, or the fixture tests fail.
// A rule that reports nothing on its failing fixture also fails them.
//
// The fixtures live in fixtures/<REQ>/pass.cue and fixtures/<REQ>/fail.cue, and fixtures/rules.test.ts tests them.
// `mise run check` runs every test under fixtures/ once. Only this file is repeated here: the others do not look for missing fixtures.
// Each case copies the kit to a temp directory, adds a rule and fixtures, and runs that command there.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { KIT, ledger, tempDir } from "./run.ts";

// A rule that reports every Goal titled "bad".
const RULE = `PREFIX : <urn:harness:>
SELECT ?id ?message ?fix WHERE {
  ?g a :Goal ; :id ?id ; :title "bad" .
  BIND("bad という Goal がある" AS ?message)
  BIND("title を直す" AS ?fix)
}
`;
const goal = (title: string) =>
  ledger(`nodes: "GOAL-0001": {kind: "Goal", title: "${title}", status: "active", metric: "m", budget: "b"}`);
// whyline check finds acceptance tests in subfolders too, and only files that end in .test.ts.
const TEST = { "acceptance/goal/REQ-zzzz.bad-goal.test.ts": "" };
const PASS = goal("good");
const FAIL = goal("bad");

/** Copy the kit, add files, and run the fixture tests. Returns the exit code and output. */
function fixtureTests(extra: Record<string, string> = {}) {
  const dir = tempDir("kit");
  for (const name of ["src", "rules", "fixtures", "acceptance", "ledger", "package.json"]) {
    cpSync(join(KIT, name), join(dir, name), { recursive: true });
  }
  symlinkSync(join(KIT, "node_modules"), join(dir, "node_modules"));
  for (const [path, body] of Object.entries(extra)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // run as a separate test run, not as a child of this one
  const r = spawnSync(process.execPath, ["--test", "fixtures/rules.test.ts"], {
    cwd: dir,
    env,
    encoding: "utf8",
    timeout: 120_000,
  });
  return { status: r.status, output: `${r.stdout}\n${r.stderr}` };
}

test("the kit's own rules and fixtures pass", () => {
  const r = fixtureTests();
  assert.equal(r.status, 0, r.output);
});

test("a new rule with both fixtures passes without adding test code", () => {
  const r = fixtureTests({
    ...TEST,
    "rules/REQ-zzzz.bad-goal.rq": RULE,
    "fixtures/REQ-zzzz/pass.cue": PASS,
    "fixtures/REQ-zzzz/fail.cue": FAIL,
  });
  assert.equal(r.status, 0, r.output);
});

const broken: Record<string, Record<string, string>> = {
  "a rule without an acceptance test": {
    "acceptance/REQ-zzzz.notes.md": "",
    "rules/REQ-zzzz.bad-goal.rq": RULE, "fixtures/REQ-zzzz/pass.cue": PASS, "fixtures/REQ-zzzz/fail.cue": FAIL,
  },
  "a rule with no fixtures": { ...TEST, "rules/REQ-zzzz.bad-goal.rq": RULE },
  "a rule without fail.cue": { ...TEST, "rules/REQ-zzzz.bad-goal.rq": RULE, "fixtures/REQ-zzzz/pass.cue": PASS },
  "a rule without pass.cue": { ...TEST, "rules/REQ-zzzz.bad-goal.rq": RULE, "fixtures/REQ-zzzz/fail.cue": FAIL },
  "a rule that reports nothing on fail.cue": {
    ...TEST,
    "rules/REQ-zzzz.bad-goal.rq": RULE,
    "fixtures/REQ-zzzz/pass.cue": PASS,
    "fixtures/REQ-zzzz/fail.cue": PASS,
  },
  "a rule that reports a violation on pass.cue": {
    ...TEST,
    "rules/REQ-zzzz.bad-goal.rq": RULE,
    "fixtures/REQ-zzzz/pass.cue": FAIL,
    "fixtures/REQ-zzzz/fail.cue": FAIL,
  },
};

for (const [name, files] of Object.entries(broken)) {
  test(`${name} fails the fixture tests`, () => {
    const r = fixtureTests(files);
    assert.notEqual(r.status, 0, r.output);
  });
}
