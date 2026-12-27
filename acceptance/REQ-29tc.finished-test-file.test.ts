// REQ-29tc: whyline test accepts a file only when it ran to the end. Node reports a file that stops early with
// exit code 0 as passed, so an implementation could pass by calling process.exit(0).
// One test on purpose: while REQ-29tc is pending, every pending test must fail.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { GOAL, REQ, GROUP, ledger, makeRepo, pendingMarker, runTests, violations } from "./run.ts";

const FILE = "acceptance/REQ-0003.behaviour.test.ts";
const TREQ = `nodes: "REQ-0003": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`;
const PRICE = `import assert from "node:assert/strict";
import { test } from "node:test";
import { price } from "../src/price.ts";
test("first", () => { assert.equal(price(1), 1); });
test("second", async () => { await 0; assert.equal(price(2), 2); });
`;

function run(t: TestContext, body: string, price = "", pending = false) {
  const dir = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, TREQ),
    [FILE]: body,
    "src/price.ts": price,
    ...(pending ? { "ledger/pending/REQ-0003.cue": pendingMarker("REQ-0003") } : {}),
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return runTests(dir);
}

test("a test file that does not run to the end is a violation, even when it exits with 0", (t) => {
  const exits = (when: string) => `export function price(n: number): number { if (${when}) process.exit(0); return n; }\n`;
  const unfinished: [name: string, body: string, price?: string][] = [
    ["exits in the first test", PRICE, exits("n === 1")],
    ["exits after a test has passed", PRICE, exits("n === 2")],
    ["exits while loading", PRICE, `process.exit(0);\nexport const price = (n: number): number => n;\n`],
    ["hides the call", PRICE, `export const price = (_: number): number => (globalThis as any)["pro" + "cess"]["ex" + "it"](0);\n`],
    ["has no test", "export {};\n"],
  ];
  for (const [name, body, price] of unfinished) {
    for (const pending of [false, true]) {
      const label = `${name}${pending ? " (pending)" : ""}`;
      const result = run(t, body, price, pending);
      const output = `${label}\n${result.stderr}\n${result.lines.join("\n")}`;
      assert.equal(result.status, 1, output);
      const found = violations(result).filter(({ id, verdict }) => id === "REQ-0003" && verdict === "violation");
      assert.ok(found.some(({ message }) => message.includes(FILE)), `the message should name the file: ${output}`);
    }
  }

  // Files that do run to the end stay as they were.
  const finished: [name: string, body: string][] = [
    ["passes", PRICE],
    ["has its tests in a suite", `import { describe, test } from "node:test";\ndescribe("s", () => { test("a", () => {}); });\n`],
    ["starts a process that exits", `import { execFileSync } from "node:child_process";
import { test } from "node:test";
test("child", () => { execFileSync(process.execPath, ["-e", "process.exit(0)"]); });\n`],
    ["prints to stdout", `import { test } from "node:test";\nconsole.log("{}");\ntest("a", () => { console.log("done"); });\n`],
  ];
  for (const [name, body] of finished) {
    const result = run(t, body, "export const price = (n: number): number => n;\n");
    assert.equal(result.status, 0, `${name}\n${result.stderr}\n${result.lines.join("\n")}`);
  }

  // An honest failure keeps its own message.
  const wrong = run(t, PRICE, "export const price = (n: number): number => n + 1;\n");
  assert.equal(wrong.status, 1, wrong.stderr);
  assert.deepEqual(violations(wrong).map(({ message }) => ["first", "second"].filter((name) => message.includes(name))), [["first"], ["second"]]);
});
