import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const req = "REQ-0003";
const nested = "acceptance/flows/REQ-0003.behaviour.test.ts";
const failing = `import assert from "node:assert/strict";
import { test } from "node:test";
test("fails", () => assert.equal(1, 2));
`;

function fixture(t: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), "whyline-test-command-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  put(root, "ledger/product.cue", `package ledger
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "${req}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}
`);
  execFileSync("git", ["init", "-qb", "main"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "--allow-empty", "-qm", "fixture"], { cwd: root });
  return root;
}

function put(root: string, file: string, data: string): void {
  const target = join(root, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
}

function whyline(root: string, command: string) {
  const run = spawnSync(process.execPath, [join(import.meta.dirname, "../../src/main.ts"), command], {
    cwd: root, encoding: "utf8", timeout: 30_000,
  });
  assert.ifError(run.error);
  return { output: run.stdout, status: run.status, diagnostic: run.stderr + run.stdout };
}

test("a nested acceptance test counts as REQ coverage and is executed", (t) => {
  const root = fixture(t);
  put(root, nested, failing);
  const check = whyline(root, "check");
  assert.equal(check.status, 0, check.diagnostic);
  assert.doesNotMatch(check.output, /"rule":"REQ-f8py"/);

  const tests = whyline(root, "test");
  assert.equal(tests.status, 1, tests.diagnostic);
  assert.match(tests.output, /"rule":"REQ-8nye","verdict":"violation","id":"REQ-0003"/);
});

test("pending acceptance is type-checked and run with a real TypeScript 5 compiler", (t) => {
  const root = fixture(t);
  put(root, "ledger/pending/REQ-0003.cue", `package ledger\npending: "${req}": true\n`);
  put(root, "tsconfig.json", JSON.stringify({ include: ["unrelated/*.ts"] }));
  put(root, "unrelated/broken.ts", 'const unrelated: number = "not part of the acceptance test";');
  const modules = join(root, "node_modules");
  mkdirSync(modules);
  symlinkSync(join(import.meta.dirname, "../../node_modules/typescript-for-deps"), join(modules, "typescript"), "dir");
  const version = execFileSync(process.execPath, [join(modules, "typescript/bin/tsc"), "--version"], { encoding: "utf8" });
  assert.match(version, /^Version 5\.9\.3\b/);

  put(root, nested, failing);
  const pending = whyline(root, "test");
  assert.equal(pending.status, 0, pending.diagnostic);
  assert.match(pending.output, /"rule":"REQ-8nye","verdict":"pending","id":"REQ-0003"/);

  put(root, nested, failing + '\nconst wrong: number = "caught by TypeScript 5";');
  const error = whyline(root, "test");
  assert.equal(error.status, 1, error.diagnostic);
  assert.match(error.output, /"rule":"REQ-8nye","verdict":"violation","id":"REQ-0003".*TS2322/);
});

test("a pending test rejects a suite that throws before registering a child", (t) => {
  const root = fixture(t);
  put(root, "ledger/pending/REQ-0003.cue", `package ledger\npending: "${req}": true\n`);
  put(root, nested, `import { describe } from "node:test";
describe("cannot register", () => { throw new Error("suite registration failed"); });
`);
  const failedSuite = whyline(root, "test");
  assert.equal(failedSuite.status, 1, failedSuite.diagnostic);
  assert.match(failedSuite.output, /"rule":"REQ-8nye","verdict":"violation","id":"REQ-0003".*suite registration failed/);
  assert.doesNotMatch(failedSuite.output, /"verdict":"pending"/);

  put(root, nested, `import assert from "node:assert/strict";
import { describe, it } from "node:test";
describe("registered", () => { it("assertion failed", () => assert.equal(1, 2)); });
`);
  const failedTest = whyline(root, "test");
  assert.equal(failedTest.status, 0, failedTest.diagnostic);
  assert.match(failedTest.output, /"rule":"REQ-8nye","verdict":"pending","id":"REQ-0003".*assertion failed/);
  assert.doesNotMatch(failedTest.output, /"verdict":"violation"/);
});

test("an actual failure cannot hide skipped or todo tests in a pending file", (t) => {
  const root = fixture(t);
  put(root, "ledger/pending/REQ-0003.cue", `package ledger\npending: "${req}": true\n`);
  for (const flag of ["skip", "todo"]) {
    put(root, nested, `import assert from "node:assert/strict";
import { describe, it } from "node:test";
describe("mixed", () => {
  it("ordinary assertion", () => assert.equal(1, 2));
  it("deferred test", { ${flag}: true }, () => assert.equal(3, 4));
});
`);
    const result = whyline(root, "test");
    assert.equal(result.status, 1, flag + ": " + result.diagnostic);
    assert.match(result.output, /"verdict":"pending","id":"REQ-0003".*ordinary assertion/);
    assert.match(result.output, new RegExp(`"verdict":"violation","id":"REQ-0003".*deferred test.*${flag}`));
  }
});
