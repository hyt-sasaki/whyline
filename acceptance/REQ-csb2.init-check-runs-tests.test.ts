// REQ-csb2: in a repository made by `whyline init`, `mise run check` also runs the acceptance tests.
// The repository comes from `mise run sandbox --keep`, which installs the packed kit and runs init.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { KIT, ledger, pendingMarker, which } from "./run.ts";

function mise(cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  const r = spawnSync("mise", args, { cwd, env, encoding: "utf8", timeout: 120_000 });
  return { status: r.status, stdout: r.stdout, out: `${r.stdout}\n${r.stderr}` };
}

test("mise run check stops on failing acceptance tests and leftover pending markers", (t) => {
  assert.ok(which("mise"), "mise is not on PATH");
  const sandbox = mise(KIT, ["run", "sandbox", "--keep"]);
  assert.equal(sandbox.status, 0, sandbox.out);
  const dir = sandbox.stdout.trim().split("\n").at(-1)!.trim();
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const trusted = [dir, process.env.MISE_TRUSTED_CONFIG_PATHS].filter(Boolean).join(delimiter);
  const check = () => mise(dir, ["run", "check"], { ...process.env, MISE_TRUSTED_CONFIG_PATHS: trusted });
  const marker = join(dir, "ledger/pending/REQ-0001.cue");
  const acceptance = (expected: number) => writeFileSync(join(dir, "acceptance/REQ-0001.sum.test.ts"),
    `import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("sum", () => { assert.equal(1 + 1, ${expected}); });\n`);
  mkdirSync(join(dir, "acceptance"), { recursive: true });
  mkdirSync(join(dir, "ledger/pending"), { recursive: true });
  writeFileSync(join(dir, "ledger/product.cue"), ledger(
    `nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}`,
    `nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0001"]}`,
    `nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}`));

  acceptance(2);
  const passing = check();
  assert.equal(passing.status, 0, `a passing test should pass:\n${passing.out}`);

  acceptance(3);
  const failing = check();
  assert.notEqual(failing.status, 0, `a failing test should stop the check:\n${failing.out}`);
  assert.match(failing.out, /REQ-0001\.sum\.test\.ts/);

  // A pending test is type-checked, so it needs TypeScript. A new repository does not have it.
  writeFileSync(marker, pendingMarker("REQ-0001"));
  const noCompiler = check();
  assert.notEqual(noCompiler.status, 0, noCompiler.out);
  assert.match(noCompiler.out, /npm i(nstall)? (-D|--save-dev) typescript @types\/node/);

  for (const name of ["typescript", "@typescript", "@types/node", "undici-types"]) {
    cpSync(join(KIT, "node_modules", name), join(dir, "node_modules", name), { recursive: true });
  }
  const pending = check();
  assert.equal(pending.status, 0, `a failing test with a marker is only pending:\n${pending.out}`);

  acceptance(2);
  const leftover = check();
  assert.notEqual(leftover.status, 0, `a passing test with a marker should stop the check:\n${leftover.out}`);
  assert.match(leftover.out, /ledger\/pending\/REQ-0001\.cue/);
});
