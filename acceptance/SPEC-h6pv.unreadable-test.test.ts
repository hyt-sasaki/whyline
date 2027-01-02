// SPEC-h6pv: when an acceptance test file cannot be loaded, the violation has its path and the runtime's reason.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, TESTED, ledger, makeRepo, runTests, violations } from "../test-support/run.ts";

test("受け入れテストのファイルを読み込めないと、message にファイルのパスと、Node.js が示した理由を書く", () => {
  const files = [
    { path: "acceptance/REQ-0003.missing-import.test.ts", body: `import "../src/total.ts";\n`, reason: /Cannot find module .*src\/total\.ts/ },
    { path: "acceptance/REQ-0003.syntax.test.ts", body: "const = 1;\n", reason: /SyntaxError/ },
  ];
  const run = runTests(makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, TESTED),
    ...Object.fromEntries(files.map(({ path, body }) => [path, body])),
  }));

  assert.equal(run.status, 1, run.stderr);
  const messages = violations(run).map(({ message }) => message);
  assert.equal(messages.length, files.length, messages.join("\n"));
  for (const [i, { path, reason }] of files.entries()) {
    assert.ok(messages[i].includes(path), messages[i]);
    assert.match(messages[i], reason);
  }
});
