import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesPrefix } from "../../../src/kernel/paths.ts";
import { gitOutput } from "../../modules/external/git.ts";
import { places, settingPaths } from "./places.ts";

test("検査の設定の一覧には、今あるファイルの場所だけを書く", () => {
  const files = gitOutput(["ls-files", "-z"]).split("\0");
  assert.deepEqual(settingPaths.filter(prefix => !files.some(path => matchesPrefix(path, prefix))), [], "移した先の場所を places.ts の settingPaths に書いてください。");
});

test("whyline のテスト、手で動かすテスト、検査の設定とコードを見分け、表示と集計だけのコードは除く", () => {
  for (const path of ["acceptance/run.ts", "test-support/run.ts", "fixtures/SPEC-0001/bad.json", "dev/kit-tests/self-use.ts", "dev/modules/merge/turn.test.ts"]) {
    assert.ok(places.test(path) && !places.setting(path), path);
  }
  for (const path of ["dev/a.test.ts", ".github/workflows/a.test.ts", "dev/tasks/dashboard/dashboard.browser.ts"]) assert.ok(places.runs(path), path);
  for (const path of ["docs/a.test.ts", "fixtures/SPEC-0001/bad.json"]) assert.ok(!places.runs(path), path);
  for (const path of [".dependency-cruiser.ts", "mise.toml", ".gitattributes", "rules/a.rq", "dev/tasks/lint/check-lint-suppressions.ts", "dev/modules/external/test-time.sh", "dev/modules/merge/turn.ts", "apm/.apm/skills/whyline-explainer/scripts/weakened.ts"]) {
    assert.ok(places.setting(path) && !places.test(path), path);
  }
  for (const path of ["src/a.ts", "dev/tasks/dashboard/html.ts", "dev/tasks/weekly/weekly-priority.ts", "dev/README.md", "ledger/reqs.cue", "docs/a.md"]) {
    assert.ok(!places.setting(path) && !places.test(path), path);
  }
});
