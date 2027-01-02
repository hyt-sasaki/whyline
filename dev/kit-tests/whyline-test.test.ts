import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { runCheck } from "../../src/tools/check.ts";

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
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["${req}"]}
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

function whyline(root: string, command: string, ...args: string[]) {
  const run = spawnSync(process.execPath, [join(import.meta.dirname, "../../src/main.ts"), command, ...args], {
    cwd: root, encoding: "utf8", timeout: 30_000,
  });
  assert.ifError(run.error);
  return { output: run.stdout, status: run.status, diagnostic: run.stderr + run.stdout };
}

test("whyline check を関数として呼んでも、成功、違反、引数の誤りのどれも、CLI と同じ出力と終了コードになる", async (t) => {
  const root = fixture(t);
  const original = process.cwd();
  let output = "";
  let errors = "";
  t.mock.method(console, "log", (line: string) => { output += line + "\n"; });
  t.mock.method(console, "error", (...args: string[]) => { errors += args.join(" ") + "\n"; });
  async function compare(expected: number, ...args: string[]) {
    output = errors = "";
    const status = await runCheck(args);
    assert.equal(status, expected, errors + output);
    assert.deepEqual({ status, output, diagnostic: errors + output }, whyline(root, "check", ...args));
  }
  try {
    process.chdir(root);
    await compare(1);
    put(root, nested, failing);
    await compare(0, "--base", "HEAD");
    await compare(2, "--base");
  } finally {
    process.chdir(original);
  }
});

test("受け入れテストのファイルを同時に動かしても、失敗はファイル名の順に出る", (t) => {
  const root = fixture(t);
  const parallel = availableParallelism() > 1;
  put(root, "order", "");
  const events = `import { appendFileSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
async function waitFor(event) {
  for (let i = 0; i < 500 && !readFileSync("order", "utf8").includes(event); i++) await delay(10);
}
`;
  put(root, "acceptance/a.test.ts", events + `
test("slow", async () => {
  appendFileSync("order", "start ");
  if (${parallel}) await waitFor("fast");
  appendFileSync("order", "slow ");
  throw new Error("first failure");
});
`);
  put(root, "acceptance/z.test.ts", events + `
test("fast", async () => {
  await waitFor("start");
  process.on("exit", () => appendFileSync("order", "fast "));
  throw new Error("last failure");
});
`);
  const run = whyline(root, "test");
  assert.equal(readFileSync(join(root, "order"), "utf8"), parallel ? "start fast slow " : "start slow fast ");
  assert.equal(run.status, 1, run.diagnostic);
  const lines = run.output.trim().split("\n");
  assert.equal(lines.length, 3, run.diagnostic);
  assert.match(lines[0], /a\.test\.ts.*first failure/);
  assert.match(lines[1], /z\.test\.ts.*last failure/);
  assert.deepEqual(JSON.parse(lines[2]), { tests: 2, violations: 2, pending: 0 });
});

test("途中で終わったテストのファイルがあれば、ほかのファイルが通っていても違反にして、そのファイルを示す", (t) => {
  const root = fixture(t);
  put(root, nested, 'import { test } from "node:test"; test("passes", (t) => t.test("inside", () => {}));');
  put(root, "acceptance/early.test.ts", "process.exit(0);");
  const run = whyline(root, "test");
  assert.equal(run.status, 1, run.diagnostic);
  const [violation, summary, ...rest] = run.output.trim().split("\n");
  assert.match(violation, /"rule":"REQ-29tc".*acceptance\/early\.test\.ts/);
  // 中にテストを持つテストも数え、結果が出る前に終わったファイルは数えない。
  assert.deepEqual([JSON.parse(summary), ...rest], [{ tests: 2, violations: 1, pending: 0 }]);
});

test("Node のテストランナーがシグナルで止まったときは、評価できないとして終わる", (t) => {
  const root = fixture(t);
  put(root, "acceptance/a.test.ts", failing);
  put(root, nested, 'process.kill(process.ppid, "SIGKILL");');
  const run = whyline(root, "test");
  assert.equal(run.status, 2, run.diagnostic);
  assert.equal(run.output, "");
  assert.match(run.diagnostic, /^cannot evaluate: .*SIGKILL/);
});

test("acceptance/ の下のフォルダーに置いた受け入れテストも、要件のテストとして数え、動かす", (t) => {
  const root = fixture(t);
  put(root, nested, failing);
  const check = whyline(root, "check");
  assert.equal(check.status, 0, check.diagnostic);
  assert.doesNotMatch(check.output, /"rule":"REQ-f8py"/);

  const tests = whyline(root, "test");
  assert.equal(tests.status, 1, tests.diagnostic);
  assert.match(tests.output, /"rule":"REQ-8nye","verdict":"violation","id":"REQ-0003"/);
});

test("実装待ちの受け入れテストも動かし、型検査にはプロジェクトの TypeScript を使う", (t) => {
  const root = fixture(t);
  put(root, "ledger/pending/REQ-0003.cue", `package ledger\npending: "${req}": true\n`);
  put(root, "tsconfig.json", JSON.stringify({ include: ["unrelated/*.ts"] }));
  put(root, "unrelated/broken.ts", 'const unrelated: number = "not part of the acceptance test";');
  const compiler = join(import.meta.dirname, "../../node_modules/typescript");
  const tsc = join(compiler, "bin/tsc");
  const { version: installed } = JSON.parse(readFileSync(join(compiler, "package.json"), "utf8")) as { version: string };
  const version = execFileSync(process.execPath, [tsc, "--version"], { encoding: "utf8" });
  assert.equal(version.trim(), "Version " + installed);

  // The kit's fallback compiler would report the same type error.
  const marker = join(root, "tsc-called");
  put(root, "node_modules/typescript/bin/tsc", `
require("node:fs").writeFileSync(${JSON.stringify(marker)}, "");
require(${JSON.stringify(tsc)});
`);
  put(root, nested, failing);
  const pending = whyline(root, "test");
  assert.equal(pending.status, 0, pending.diagnostic);
  assert.match(pending.output, /"rule":"REQ-8nye","verdict":"pending","id":"REQ-0003"/);
  assert.ok(existsSync(marker), "whyline test did not call the project's tsc");

  rmSync(marker);
  put(root, nested, failing + '\nconst wrong: number = "caught by TypeScript";');
  const error = whyline(root, "test");
  assert.equal(error.status, 1, error.diagnostic);
  assert.match(error.output, /"rule":"REQ-8nye","verdict":"violation","id":"REQ-0003".*TS2322/);
  assert.ok(existsSync(marker), "whyline test did not call the project's tsc for the type error");
});

test("実装待ちでも、テストを登録する前に describe が落ちたら違反にし、登録したテストが落ちたときは実装待ちとして通す", (t) => {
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

test("まだないファイルを import するテストには、先に読み込めるようにする直し方を書き、そのとおりにすると実装待ちにできる", (t) => {
  const root = fixture(t);
  const other = "REQ-0004";
  const marker = (id: string) => `ledger/pending/${id}.cue`;
  const mark = (id: string) => put(root, marker(id), `package ledger\npending: "${id}": true\n`);
  put(root, "ledger/other.cue", `package ledger\nnodes: "${other}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}
nodes: "DEC-0004": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["${other}"]}\n`);
  for (const id of [req, other]) {
    put(root, `acceptance/${id}.total.test.ts`, `import assert from "node:assert/strict";
import { test } from "node:test";
import { total } from "../src/total.ts";
test("total", () => assert.equal(total(), 2));
`);
  }
  mark(other);
  const before = whyline(root, "test");
  assert.equal(before.status, 1, before.diagnostic);
  const fixes = (id: string) => before.output.trim().split("\n").map(line => JSON.parse(line) as Record<"id" | "message" | "fix", string>)
    .filter(row => row.id === id && row.message.includes("ERR_MODULE_NOT_FOUND")).map(({ fix }) => fix);
  const [unmarked, ...more] = fixes(req);
  const [marked, ...rest] = fixes(other);
  assert.deepEqual([more, rest], [[], []], before.output);
  for (const fix of [unmarked, marked]) assert.match(fix, /^上の理由を直し、.*中身のない関数を先に置いてください/);
  assert.ok(unmarked.includes(marker(req)), unmarked);
  assert.ok(!marked.includes(marker(other)), marked);

  put(root, "src/total.ts", "export function total(): number { return 0; }\n");
  mark(req);
  const after = whyline(root, "test");
  assert.equal(after.status, 0, after.diagnostic);
});

test("実装待ちのファイルに skip か todo のテストがあれば、ほかのテストが落ちていても違反にする", (t) => {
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
