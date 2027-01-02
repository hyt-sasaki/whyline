import type { Places } from "../../../apm/.apm/skills/whyline-explainer/scripts/public.ts";
import { matchesPrefix } from "../../../src/kernel/paths.ts";

// mise.toml と whyline test が動かす場所。画面のテストなど、手で動かすものも入れる。
const runs = /^(?:acceptance|dev|fixtures|\.github\/workflows)\/(?:.*\/)?[^/]*(?:\.(?:test|browser)|-time)\.ts$/;
const testSide = /^(?:acceptance|test-support|fixtures|scenarios|dev\/kit-tests)\/|\.(?:test|browser)\.ts$|fixture|\/fake-|\/sandbox\.ts$/;
// 末尾が / なら配下も含む。名前を変えると一覧に出なくなるので、どれも今あることをテストで確かめる。
export const settingPaths = [
  "rules/", "policy/", "config/", "apm/config/", ".github/", ".codex/", ".claude/settings.json", "ledger/paths.cue", "ledger/schema.cue",
  "mise.toml", "mise.lock", "hk.pkl", "oxlint.config.ts", "oxlint-suppressions.json", ".dependency-cruiser.ts", "tsconfig.json", "package.json",
  // 解説の検査と、弱めた検査を見つける処理。whyline 自身も、配るファイルを使う。
  "apm/.apm/skills/whyline-explainer/scripts/",
];
// dev/ は、合否を決めるコードと見分けられないものを全部載せる。除くのは、合否に関わらない表示と集計だけ。
// 自動マージの判断は dev/modules/ にあるので、ページのコードはすべて除ける。
export const display = /^dev\/tasks\/(?:dashboard\/|weekly\/weekly-priority\.ts$)|\.md$/;

/** whyline の検査の場所。 */
export const places: Places = {
  test: path => testSide.test(path),
  runs: path => runs.test(path),
  setting: path => path === ".gitattributes" || settingPaths.some(prefix => matchesPrefix(path, prefix)) ||
    (path.startsWith("dev/") && !display.test(path) && !testSide.test(path)),
};
