import { defineConfig } from "oxlint";
import tsconfig from "./tsconfig.json" with { type: "json" };

// JSON.parse の戻り値のように、any と書かなくても型の確認が外れる所を落とす。
const unsafeAny = ["argument", "assignment", "call", "member-access", "return"].map(name => `typescript/no-unsafe-${name}`);
// まだ直していないファイル。行を足さない。直したら消し、空になったら一覧も消す（#572）。
const notFixedYet = [
  ".github/workflows/check-workflows.ts",
  "dev/artifacts-put.ts",
  "dev/audit-weekly.test.ts",
  "dev/audit-weekly.ts",
  "dev/autolinks-apply.ts",
  "dev/body-check.test.ts",
  "dev/body-check.ts",
  "dev/check-instructions.ts",
  "dev/check-lint-suppressions.ts",
  "dev/deps-diff.test.ts",
  "dev/external/boundary.test.ts",
  "dev/github/api.ts",
  "dev/github/ci.ts",
  "dev/id-format.ts",
  "dev/issue-pr/check-goal-completion.ts",
  "dev/issue-pr/output-diff.ts",
  "dev/kit-tests/apm.test.ts",
  "dev/kit-tests/edit-feedback.test.ts",
  "dev/kit-tests/guard-worktrees.test.ts",
  "dev/kit-tests/policy.test.ts",
  "dev/kit-tests/self-use.test.ts",
  "dev/kit-tests/session-start.test.ts",
  "dev/kit-tests/whyline-changes.test.ts",
  "dev/kit-tests/whyline-test.test.ts",
  "dev/kit-tests/whyline-upstream.test.ts",
  "dev/kit/bundle.ts",
  "dev/kit/distribution.ts",
  "dev/kit/version.test.ts",
  "dev/lint.test.ts",
  "dev/merge/auto-merge.test.ts",
  "dev/merge/auto-merge.ts",
  "dev/merge/cross-review.test.ts",
  "dev/merge/cross-review.ts",
  "dev/merge/merge-route.test.ts",
  "dev/merge/merge-route.ts",
  "dev/merge/review-route.ts",
  "dev/metrics.ts",
  "dev/modules/merge/turn.ts",
  "dev/scenarios.ts",
  "dev/skill-commands.ts",
  "dev/start.test.ts",
  "dev/tests-time.test.ts",
  "dev/tests-time.ts",
  "dev/weekly-reporter.ts",
  "dev/weekly-viewpoints.test.ts",
  "src/external/agent-hook.ts",
  "src/external/cue.ts",
  "src/external/opa.ts",
  "src/external/shell.ts",
  "src/kernel/changes.ts",
  "src/kernel/node-version.ts",
  "src/kernel/paths.ts",
  "src/tools/query.ts",
];

export default defineConfig({
  ignorePatterns: ["**/*", "!/.dependency-cruiser.ts",
    ...tsconfig.include.filter(path => !path.endsWith(".ts")).map(dir => `!/${dir}/**/*.{ts,tsx,cts,mts}`)],
  options: { typeAware: true, respectEslintDisableDirectives: false },
  plugins: ["eslint", "typescript", "unicorn", "oxc", "import"],
  categories: { correctness: "error" },
  jsPlugins: ["./dev/external/test-title-lint.ts"],
  rules: {
    "whyline/japanese-test-title": "error",
    "typescript/no-explicit-any": "error",
    ...Object.fromEntries(unsafeAny.map(rule => [rule, "error"])),
    "import/no-commonjs": ["error", { allowConditionalRequire: false }],
    "no-restricted-imports": ["error", {
      patterns: [{
        regex: "(?:^|/)github/api(?:\\.[jt]s)?(?:[?#].*)?$",
        message: "dev/github/ に用途の名前の関数を足し、それを import する。--suppress-all は使わない",
      }],
    }],
    "typescript/no-floating-promises": ["error", {
      allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test", "it", "describe", "suite"] }],
    }],
    "typescript/no-misused-promises": "error",
    "typescript/await-thenable": "error",
    "typescript/switch-exhaustiveness-check": "error",
    // 文字数を数えるために文字列を展開する 6 か所に当たる。
    "typescript/no-misused-spread": "off",
    // 制御文字を意図して置き換える 1 か所に当たる。
    "no-control-regex": "off",
    // 何も出力しないテストの reporter 1 か所に当たる。
    "require-yield": "off",
  },
  overrides: [{
    files: ["dev/github/**", "dev/merge/**", "dev/**/*.test.ts"],
    rules: { "no-restricted-imports": "off" },
  }, {
    // import した名前の再公開を止める。export … from は check:deps が検出する。
    files: ["src/external/**", "dev/external/**"],
    rules: { "unicorn/prefer-export-from": "error" },
  }, {
    files: notFixedYet,
    rules: Object.fromEntries(unsafeAny.map(rule => [rule, "off"])),
  }],
});
