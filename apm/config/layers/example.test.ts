// このファイルを製品の acceptance/REQ-xxxx.layers.test.ts にコピーし、xxxx は製品の REQ の ID に合わせます。
// 製品で使う道具を入れ、次の 3 ファイルと下の target を製品に合わせてください。
// npm install -D --save-exact dependency-cruiser@18.9.1 oxlint@1.99.0 oxlint-tsgolint@7.1.2000 typescript@7.1.2 @types/node@24
// .dependency-cruiser.ts
//   import layers from "./apm_modules/hyt-sasaki/whyline/apm/config/layers/dependency-cruiser.mts";
//   export default await layers(["src/order"]);
// oxlint.config.ts
//   import layers from "./apm_modules/hyt-sasaki/whyline/apm/config/layers/oxlint.mts";
//   export default layers(["src/order"]);
//   製品独自の lint 規則も使う場合は、上の export を次のように書き換えます。
//   export default { extends: [layers(["src/order"])], rules: { "no-debugger": "error" } };
//   ...layers(["src/order"]) で展開すると ignorePatterns も引き継ぎ、src/order の外で製品の規則が効かなくなります。
//   外から届いた返事を読み替えるファイルが分岐の上限を超えるときは、そのファイルだけ上限を上げます。
//   export default { extends: [layers(["src/order"])], overrides: [{ files: ["src/order/adapters/reply.ts"], rules: { complexity: ["error", 8] } }] };
// tsconfig.json
//   { "extends": "./apm_modules/hyt-sasaki/whyline/apm/config/tsconfig.json", "include": ["src"] }
//   extends を使わない場合は、lib を es2025 以上にし、allowImportingTsExtensions を true にします。
// apm_modules/ は Git に入りません。CI でも、検査の前に次の 2 つを順に実行してください。
//   mise exec -- apm install --target codex
//   mise exec -- apm compile
// Claude Code だけで使っているなら、--target codex は付けません。
// Claude Code と Codex の両方で使っているとき、2 つ目を抜くと、apm audit --ci が「.claude/rules/whyline.md がない」と報告して止まります。
//
// 設定で対象を狭めても、下の違反例が残ればテストは通ることがあります。
// 設定を変える PR は人が読み、検査から外れる場所を確かめてください。
// respectEslintDisableDirectives が効くのは eslint-disable だけです。
// コメントで oxlint-disable と書くと規則を無効にできるので、その追加も人が確認してください。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { test } from "node:test";

const target = "src/order";

function run(cwd: string, tool: string, args: string[], status = 0) {
  const r = spawnSync(process.execPath, [resolve("node_modules", tool), ...args, "src"], {
    cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
  });
  assert.ifError(r.error);
  assert.equal(r.status, status, r.stderr || r.stdout);
  return r.stdout;
}

function dependencies(cwd: string) {
  // 通常の終了コードは違反が 256 件で 0 に戻るため、JSON の違反一覧で判定する。
  const out = run(cwd, "dependency-cruiser/bin/dependency-cruiser.mjs", ["--output-type", "json"]);
  return JSON.parse(out) as {
    modules: { source: string; couldNotResolve?: boolean }[];
    summary: { violations: { from: string; to: string; rule: { name: string; severity: string } }[] };
  };
}

function lint(cwd: string, expectedStatus: number) {
  const out = run(cwd, "oxlint/bin/oxlint", ["--format=json"], expectedStatus);
  return JSON.parse(out) as {
    diagnostics: { filename: string; code: string; severity: string }[];
    number_of_files: number;
  };
}

test("3 層の規則が違反例を見つけ、製品のコードが規則を守る", (t) => {
  // 製品の設定で違反例だけを調べる。本物の src/ には書き込まない。
  const dir = mkdtempSync(join(tmpdir(), "whyline-layers-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const folder of ["node_modules", "apm_modules"]) symlinkSync(resolve(folder), join(dir, folder), "junction");
  for (const file of ["package.json", "tsconfig.json", ".dependency-cruiser.ts", "oxlint.config.ts"]) {
    copyFileSync(file, join(dir, file));
  }
  // ほかにも設定に指定したフォルダーがあれば、その名前だけを残す。
  cpSync("src", join(dir, "src"), { recursive: true, filter: (path) => lstatSync(path).isDirectory() });
  const files = {
    [`${target}/adapters/store.ts`]: "export type Store = string;",
    [`${target}/app/import.ts`]: 'import type { Store } from "../adapters/store.ts"; export type X = Store;',
    [`${target}/domain/io.ts`]: 'import "node:fs";',
    [`${target}/domain/a.ts`]: 'import "./b.ts";',
    [`${target}/domain/b.ts`]: 'import "./a.ts";',
    "src/outside.ts": `import "./${posix.relative("src", target)}/domain/io.ts";`,
    [`${target}/app/branches.ts`]: "export const x = (n: number) => n > 1 ? 2 : n > 0 ? 1 : 0;",
    [`${target}/domain/state.ts`]: 'export function f(s: "a" | "b") { switch (s) { case "a": return 1; } }',
  };
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), body);
  }

  const { violations } = dependencies(dir).summary;
  function expectRule(name: string, ...sources: string[]) {
    const found = violations.some(({ from, rule }) =>
      rule.severity === "error" && rule.name === `${target}/${name}` && sources.includes(from));
    assert.ok(found, `${name} の違反が見つかりません。 ${sources.join(", ")}`);
  }
  expectRule("app-dependencies", `${target}/app/import.ts`);
  expectRule("domain-only", `${target}/domain/io.ts`);
  expectRule("public-entry", "src/outside.ts");
  expectRule("no-cycles", `${target}/domain/a.ts`, `${target}/domain/b.ts`);

  const { diagnostics } = lint(dir, 1);
  for (const [file, code] of [
    [`${target}/app/branches.ts`, "eslint(complexity)"],
    [`${target}/domain/state.ts`, "typescript(switch-exhaustiveness-check)"],
  ]) {
    assert.ok(diagnostics.some((d) => d.severity === "error" && d.filename === file && d.code === code),
      `${code} の違反が見つかりません。 ${file}`);
  }

  const real = dependencies(".");
  assert.deepEqual(real.summary.violations.map(({ from, to, rule }) => `${rule.name} ${from} -> ${to}`), []);
  const inTarget = (file: string) => file.startsWith(`${target}/`);
  assert.ok(real.modules.some(({ source, couldNotResolve }) => !couldNotResolve && inTarget(source)),
    `${target} の依存を調べたファイルが 0 件です`);
  const result = lint(".", 0);
  assert.deepEqual(result.diagnostics.filter((d) => d.severity === "error"), []);
  const linted = run(".", "oxlint/bin/oxlint", ["--debug=files"]).split(/\r?\n/);
  assert.ok(result.number_of_files > 0 && linted.some(inTarget), `${target} で Oxlint が調べたファイルが 0 件です`);
});
