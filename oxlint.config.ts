import { defineConfig } from "oxlint";
import tsconfig from "./tsconfig.json" with { type: "json" };

// JSON.parse の戻り値のように、any と書かなくても型の確認が外れる所を落とす。
const unsafeAny = ["argument", "assignment", "call", "member-access", "return"].map(name => `typescript/no-unsafe-${name}`);
// まだ直していないファイル。行を足さない。直したら消し、空になったら一覧も消す（#572）。
const notFixedYet = ["dev/tasks/pr-check/artifacts-put.ts"];

export default defineConfig({
  ignorePatterns: ["**/*", "!/.dependency-cruiser.ts",
    ...tsconfig.include.filter(path => !path.endsWith(".ts")).map(dir => `!/${dir}/**/*.{ts,tsx,cts,mts}`)],
  options: { typeAware: true, respectEslintDisableDirectives: false },
  plugins: ["eslint", "typescript", "unicorn", "oxc", "import"],
  categories: { correctness: "error" },
  jsPlugins: ["./dev/modules/external/test-title-lint.ts"],
  rules: {
    "whyline/japanese-test-title": "error",
    "typescript/no-explicit-any": "error",
    ...Object.fromEntries(unsafeAny.map(rule => [rule, "error"])),
    "import/no-commonjs": ["error", { allowConditionalRequire: false }],
    "no-restricted-imports": ["error", {
      patterns: [{
        regex: "(?:^|/)github/api(?:\\.[jt]s)?(?:[?#].*)?$",
        message: "dev/modules/github/ に用途の名前の関数を足し、それを import する。--suppress-all は使わない",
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
    files: ["dev/modules/github/**", "dev/tasks/auto-merge/**", "dev/**/*.test.ts"],
    rules: { "no-restricted-imports": "off" },
  }, {
    // import した名前の再公開を止める。export … from は check:deps が検出する。
    files: ["src/external/**", "dev/modules/external/**"],
    rules: { "unicorn/prefer-export-from": "error" },
  }, {
    files: notFixedYet,
    rules: Object.fromEntries(unsafeAny.map(rule => [rule, "off"])),
  }],
});
