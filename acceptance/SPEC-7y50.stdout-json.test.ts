// SPEC-7y50: every whyline command prints only JSON lines to stdout, and no result or next step to stderr.
// SPEC-fk92, SPEC-n2qg, SPEC-gw3j and SPEC-6edn read each line of check, query and route as JSON, SPEC-avk3 that of guard.
// SPEC-fg0f reads the line of init. --text is the exception, and SPEC-92k8 tests it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, TESTED, cli, ledger, makeRepo, runTests } from "../test-support/run.ts";

test("受け入れテストが文を出しても、whyline test の標準出力は JSON だけになる", () => {
  const talking = `import { test } from "node:test";\nconsole.log("loading");\ntest("talks", () => { console.log("running"); });\n`;
  const run = runTests(makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, TESTED),
    "acceptance/REQ-0003.total.test.ts": talking,
  }));

  assert.equal(run.status, 0, run.stderr);
  for (const line of run.lines) assert.equal(typeof JSON.parse(line), "object", line);
});

test("whyline init がうまくいったとき、標準エラーには何も出さない", () => {
  const run = cli(makeRepo({ "README.md": "# product\n" }), ["init"], { env: { NODE_NO_WARNINGS: "1" } }); // Older Node.js versions print their own warnings there.

  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "");
});
