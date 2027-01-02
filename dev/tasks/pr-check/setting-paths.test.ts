import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesPrefix } from "../../../src/kernel/paths.ts";
import { gitOutput } from "../../modules/external/git.ts";
import { settingPaths } from "./weakened.ts";

test("検査の設定の一覧には、今あるファイルの場所だけを書く", () => {
  const files = gitOutput(["ls-files", "-z"]).split("\0");
  assert.deepEqual(settingPaths.filter(prefix => !files.some(path => matchesPrefix(path, prefix))), [], "移した先の場所を weakened.ts の settingPaths に書いてください。");
});
