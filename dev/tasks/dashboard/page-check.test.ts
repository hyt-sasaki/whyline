import { execFile } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { baseCommit } from "../../modules/external/check-base.ts";
import { cannotOpenPage } from "../../modules/external/check-browser.ts";
import { changedFiles } from "../../modules/external/git.ts";

// 約 20 CPU 秒かかるので、公開ページか画面の検査を変えたときだけ動かす。
const places = ["dev/tasks/dashboard/", "dev/modules/external/check-browser.ts"];

test("公開ページのコードを変えたら、画面の検査（mise run roadmap:check）も通る", { timeout: 120_000 }, async t => {
  const cwd = join(import.meta.dirname, "../../..");
  const paths = [...changedFiles({ cwd }, baseCommit(cwd)).keys()];
  if (!paths.some(path => places.some(place => path.startsWith(place)))) return;
  const reason = await cannotOpenPage(process.getuid?.(), process.env);
  if (reason) {
    t.diagnostic(`画面の検査は動かしていません。CI で動きます。${reason}`);
    return;
  }
  await promisify(execFile)(process.execPath, [join(import.meta.dirname, "dashboard.browser.ts")], { cwd });
});
