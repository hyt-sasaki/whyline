// REQ-29tc: whyline test accepts a file only when it ran to the end. Node reports a file that stops early with
// exit code 0 as passed, so an implementation could pass by calling process.exit(0).
// One test on purpose: while REQ-29tc is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, REQ, GROUP, assertClean, ledger, makeRepo, pendingMarker, runTests, violations } from "./run.ts";

const TREQ = `nodes: "REQ-0003": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`;
const priceTest = (path: string) => `import assert from "node:assert/strict";
import { test } from "node:test";
import { price } from "../${path}";
test("first", () => { assert.equal(price(1), 1); });
test("second", async () => { await 0; assert.equal(price(2), 2); });
`;

type Example = [name: string, body: { price: string } | { test: string }];

function run(examples: Example[], pending = false) {
  const files: Record<string, string> = { "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, TREQ) };
  if (pending) files["ledger/pending/REQ-0003.cue"] = pendingMarker("REQ-0003");
  // Node runs the files in separate processes. An early exit must not hide the next example.
  const cases = examples.map(([name, body]) => {
    const key = name.replaceAll(" ", "-");
    const file = `acceptance/REQ-0003.${key}.test.ts`;
    if ("price" in body) {
      const path = `src/${key}.ts`;
      files[path] = body.price;
      files[file] = priceTest(path);
    } else files[file] = body.test;
    return { file, name };
  });
  const result = runTests(makeRepo(files));
  const output = [pending ? "pending" : "active", result.stderr, ...result.lines].join("\n");
  return { cases, result, output };
}

test("a test file that does not run to the end is a violation, even when it exits with 0", () => {
  const exits = (when: string) => ({ price: `export function price(n: number): number { if (${when}) process.exit(0); return n; }\n` });
  const unfinished: Example[] = [
    ["exits in the first test", exits("n === 1")],
    ["exits after a test has passed", exits("n === 2")],
    ["exits while loading", { price: `process.exit(0);\nexport const price = (n: number): number => n;\n` }],
    ["hides the call", { price: `export const price = (_: number): number => (globalThis as any)["pro" + "cess"]["ex" + "it"](0);\n` }],
    ["has no test", { test: "export {};\n" }],
  ];
  for (const pending of [false, true]) {
    const { cases, result, output } = run(unfinished, pending);
    const found = violations(result).filter(({ id, verdict, rule }) => id === "REQ-0003" && verdict === "violation" && rule === "REQ-29tc");
    for (const { name, file } of cases) {
      assert.ok(found.some(({ message }) => message.includes(file)), `${name}: missing ${file}\n${output}`);
    }
    assert.equal(result.status, 1, output);
  }

  // Files that do run to the end stay as they were.
  const finished: Example[] = [
    ["passes", { price: "export const price = (n: number): number => n;\n" }],
    ["has its tests in a suite", { test: `import { describe, test } from "node:test";\ndescribe("s", () => { test("a", () => {}); });\n` }],
    ["starts a process that exits", { test: `import { execFileSync } from "node:child_process";
import { test } from "node:test";
test("child", () => { execFileSync(process.execPath, ["-e", "process.exit(0)"]); });\n` }],
    ["prints to stdout", { test: `import { test } from "node:test";\nconsole.log("{}");\ntest("a", () => { console.log("done"); });\n` }],
  ];
  try {
    assertClean(run(finished).result, "files that run to the end");
  } catch (error) {
    for (const example of finished) assertClean(run([example]).result, example[0]);
    throw error;
  }

  // An honest failure keeps both messages and must set the exit code on its own.
  const wrong = run([["wrong price", { price: "export const price = (n: number): number => n + 1;\n" }]]);
  assert.equal(wrong.result.status, 1, wrong.output);
  assert.deepEqual(violations(wrong.result).map(({ message }) => ["first", "second"].filter((name) => message.includes(name))),
    [["first"], ["second"]], `wrong price should name both first and second\n${wrong.output}`);
});
