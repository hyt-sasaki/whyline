// SPEC-4vjv: a file that only a workflow's run: line calls is on neither side; naming it check in ledger/paths.cue puts it on the check side.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertClean, violations } from "../test-support/run.ts";
import { TABLE, repo, table } from "./path-rows.ts";

const BASE = {
  ".github/workflows/check.yml": "on: push\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: sh docs/ci.sh\n",
  "docs/ci.sh": "npm test\n",
};
const HARD = { ".github/": "hard" };
const CHANGE = { "docs/ci.sh": "true\n", "src/a.ts": "2\n" };

test("ワークフローの run: 行から呼ばれるだけのファイルは、実装と一緒に変えても違反にしない", async (t) => {
  const { commit, check } = repo(t, { ...BASE, [TABLE]: table(HARD) });
  commit(CHANGE);

  assertClean(await check(), "called from run: only");
});

test("paths.cue に check と書いたファイルは、run: 行から呼ばれるものも検査側に数える", async (t) => {
  const { commit, check } = repo(t, { ...BASE, [TABLE]: table({ ...HARD, "docs/ci.sh": "check" }) });
  commit(CHANGE);

  const run = await check();

  assert.deepEqual(violations(run).map(({ rule, id }) => [rule, id]), [["SPEC-2cmn", "docs/ci.sh"]], run.lines.join("\n"));
});
