// SPEC-v6tn: a skipped acceptance test is a violation. It checks nothing, yet its REQ counted as verified.
// One test on purpose: while SPEC-v6tn is pending, every pending test must fail.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";
import { GOAL, REQ, GROUP, ledger, makeRepo, pendingMarker, runTests, violations } from "./run.ts";

const FILE = "REQ-0003.behaviour.test.ts";
const TREQ = `nodes: "REQ-0003": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`;
const HEAD = `import assert from "node:assert/strict";
import { describe, test } from "node:test";
test("runs", () => {});
`;
const FAILS = "() => { assert.equal(1, 2); }";

test("飛ばした受け入れテストを、ファイルとテストの名前を示して違反にする", (t) => {
  const run = (body: string, pending = false) => {
    const dir = makeRepo({
      "ledger/ledger.cue": ledger(GOAL, REQ, GROUP, TREQ),
      [`acceptance/${FILE}`]: HEAD + body,
      ...(pending ? { "ledger/pending/REQ-0003.cue": pendingMarker("REQ-0003") } : {}),
    });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return runTests(dir);
  };

  const skipped: [body: string, names: string[]][] = [
    [`test.skip("left out", ${FAILS});`, ["left out"]],
    [`test("only on a Mac", { skip: "needs macOS" }, ${FAILS});`, ["only on a Mac"]],
    [`test("gives up", (t) => { t.skip(); });`, ["gives up"]],
    [`test.todo("later");`, ["later"]],
    [`test("fails for now", { todo: true }, ${FAILS});`, ["fails for now"]],
    [`describe.skip("whole suite", () => { test("inside", ${FAILS}); });`, ["whole suite"]],
    [`describe("suite", () => { test.skip("deep", ${FAILS}); });`, ["deep"]],
    [`test.skip("one", ${FAILS});\ntest.skip("two", ${FAILS});`, ["one", "two"]],
  ];
  for (const [body, names] of skipped) {
    const result = run(body);
    const output = `${body}\n${result.stderr}\n${result.lines.join("\n")}`;
    assert.equal(result.status, 1, output);
    const found = violations(result);
    assert.equal(found.length, names.length, output);
    for (const name of names) {
      const row = found.find(({ message }) => message.includes(name));
      assert.ok(row, output);
      assert.deepEqual([row.id, row.rule, row.verdict], ["REQ-0003", "SPEC-v6tn", "violation"], output);
      assert.ok(row.message.includes(FILE), output);
      assert.match(String(row.fix), /ledger\/pending/, output);
    }
  }

  // A pending marker does not excuse a skipped test.
  const waiting = run(`test.skip("left out", ${FAILS});`, true);
  assert.equal(waiting.status, 1, waiting.stderr);
  assert.ok(violations(waiting).some(({ message, verdict }) => verdict === "violation" && message.includes("left out")), waiting.lines.join("\n"));

  // 対：名前や文字列に skip があるだけなら通る
  const plain = run(`test("skip and todo", () => { assert.equal("skip", "skip"); });`);
  assert.equal(plain.status, 0, `${plain.stderr}\n${plain.lines.join("\n")}`);
});
