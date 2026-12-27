import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const root = join(import.meta.dirname, "..");
const oxlint = "node_modules/oxlint/bin/oxlint";
const comments = join(import.meta.dirname, "check-lint-comments.ts");

function project(t: TestContext, withTsgolint = true) {
  const cwd = mkdtempSync(join(tmpdir(), "whyline-lint-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const file of ["package.json", "tsconfig.json", "oxlint.config.ts"]) {
    copyFileSync(join(root, file), join(cwd, file));
  }
  // Leave the real installation alone, including while check:lint runs in parallel.
  const modules = withTsgolint ? "node_modules" : "node_modules/oxlint";
  mkdirSync(dirname(join(cwd, modules)), { recursive: true });
  symlinkSync(join(root, modules), join(cwd, modules), "junction");
  function put(file: string, source: string) {
    const path = join(cwd, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  }
  function run(...args: string[]) {
    const result = spawnSync(process.execPath, args, {
      cwd, encoding: "utf8", timeout: 30_000, env: { ...process.env, PATH: dirname(process.execPath) },
    });
    assert.ifError(result.error);
    return result;
  }
  return { put, run };
}

test("型を使う 4 規則と correctness は見本ごとに指定の規則で落ち、直すと通る", (t) => {
  const { put, run } = project(t);
  const cases = [
    {
      file: "src/float.ts", rule: "typescript(no-floating-promises)",
      bad: "async function test() {}\ntest();",
      fixed: "async function test() {}\nawait test();",
    }, {
      file: "dev/misuse.ts", rule: "typescript(no-misused-promises)",
      bad: "declare function ok(): Promise<boolean>;\nif (ok()) console.log(1);",
      fixed: "declare function ok(): Promise<boolean>;\nif (await ok()) console.log(1);",
    }, {
      file: "fixtures/await.ts", rule: "typescript(await-thenable)",
      bad: "declare const n: number; await n;",
      fixed: "declare const n: Promise<number>; await n;",
    }, {
      file: "acceptance/switch.ts", rule: "typescript(switch-exhaustiveness-check)",
      bad: 'export function rank(x: "a" | "b") { switch (x) { case "a": return 1; } }',
      fixed: 'export function rank(x: "a" | "b") { switch (x) { case "a": return 1; case "b": return 2; } }',
    }, {
      file: ".github/workflows/unused.ts", rule: "eslint(no-unused-vars)",
      bad: "// eslint-disable-next-line no-unused-vars\nconst unused = 1;",
      fixed: "export const used = 1;",
    },
  ];
  // Batch the samples, but match each error to its own file as well as its rule.
  for (const { file, bad } of cases) put(file, bad);
  const bad = run(oxlint, "--format=json");
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  const { diagnostics }: { diagnostics: { filename: string; code: string; severity: string }[] } = JSON.parse(bad.stdout);
  assert.deepEqual(diagnostics.map(d => `${d.filename} ${d.code} ${d.severity}`).sort(),
    cases.map(({ file, rule }) => `${file} ${rule} error`).sort());

  for (const { file, fixed } of cases) put(file, fixed);
  put("dev/node.test.ts", `import { test, it, describe, suite } from "node:test";
    test("a", () => {}); it("b", () => {}); describe("c", () => {}); suite("d", () => {});`);
  const fixed = run(oxlint, "--format=json");
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  const report = JSON.parse(fixed.stdout);
  assert.deepEqual(report.diagnostics, []);
  assert.equal(report.number_of_files, cases.length + 1);
});

test("一覧の外からの GitHub API の import は型、再 export、動的 import も直し方つきで拒む", (t) => {
  const { put, run } = project(t);
  put("dev/github/api.ts", "export type Api = string; export const github = 1;");
  put("dev/github/issues.ts", 'export { github as listIssues } from "../github/api.ts";');
  const allowed = [
    "dev/dashboard/data.ts", "dev/roadmap/issue.ts", "dev/weekly-viewpoints.ts", "dev/metrics.ts",
    "dev/artifacts-put.ts", "dev/autolinks-apply.ts", "dev/body-check.ts", "dev/run.test.ts", "dev/nested/run.test.ts",
  ];
  for (const file of allowed) {
    const dir = dirname(file) === "dev" ? "." : "..";
    put(file, `export { github } from "${dir}/github/api.ts";`);
  }
  const cases = [
    ["dev/other.ts", 'import { github } from "./github/api.ts"; export { github };'],
    ["dev/nested/type.ts", 'import type { Api } from "../github/api.ts"; export type { Api };'],
    ["src/reexport.ts", 'export * from "../dev/github/api.ts";'],
    ["acceptance/run.test.ts", 'export const load = () => import("../dev/github/api.ts");'],
  ];
  for (const [file, source] of cases) put(file, source);
  const bad = run(oxlint, "--format=json");
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  const { diagnostics }: { diagnostics: { filename: string; code: string; severity: string; help: string }[] } = JSON.parse(bad.stdout);
  assert.deepEqual(diagnostics.map(d => d.filename).sort(), cases.map(([file]) => file).sort());
  for (const d of diagnostics) {
    assert.equal(d.code, "eslint(no-restricted-imports)");
    assert.equal(d.severity, "error");
    assert.equal(d.help, "dev/github/ に用途の名前の関数を足し、それを import する");
  }

  for (const [file] of cases) {
    const dir = file === "dev/other.ts" ? "." : file.startsWith("dev/") ? ".." : "../dev";
    put(file, `export { listIssues } from "${dir}/github/issues.ts";`);
  }
  const fixed = run(oxlint, "--format=json");
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.equal(JSON.parse(fixed.stdout).number_of_files, allowed.length + cases.length + 2);
});

test("tsconfig の対象外にしかファイルがなければ合格にしない", (t) => {
  const { put, run } = project(t);
  put("other/outside.ts", "export const ok = 1;");
  put("dev/outside.js", "export const ok = 1;");
  const result = run(oxlint);
  assert.equal(result.status, 1);
  assert.match(result.stdout + result.stderr, /No files found to lint/);
  const empty = run(comments);
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /コメントを検査するファイルがありません/);
});

test("違反のないファイルでも oxlint-tsgolint がなければ合格にしない", (t) => {
  const { put, run } = project(t, false);
  put("dev/ok.ts", "export const ok = 1;");
  const result = run(oxlint);
  assert.equal(result.status, 1);
  assert.match(result.stdout + result.stderr, /oxlint-tsgolint/);
});

test("検査を止めるコメントを場所・指示・直し方とともに報告し、消すと通る", (t) => {
  const { put, run } = project(t);
  const file = "dev/comments.ts";
  const cases = [
    ["/* oxlint-disable */", "oxlint-disable", 4],
    ["// oxlint-enable", "oxlint-enable", 4],
    ["/* eslint-disable */", "eslint-disable", 4],
    ["// eslint-disable-next-line no-unused-vars", "eslint-disable-next-line", 4],
    ["/*eslint-enable*/", "eslint-enable", 3],
    ["// @ts-ignore: 理由", "@ts-ignore", 4],
    ["/// @ts-nocheck", "@ts-nocheck", 5],
    ['"例"; // oxlint-disable-line', "oxlint-disable-line", 9],
  ] as const;
  const fixed = [
    'export const example = "// @ts-ignore";',
    'export const template = `/* oxlint-disable */`;',
    "// @ts-expect-error 型の誤りを確かめる",
    'export const n: number = "x";',
  ];
  put(file, [...cases.map(([source]) => source), ...fixed].join("\r\n"));
  const bad = run(comments);
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  assert.deepEqual(bad.stderr.trim().split(/\r?\n/), cases.map(([, rule, column], i) =>
    `${file}:${i + 1}:${column}: ${rule}: コメントを消し、コードを直す`));

  put(file, fixed.join("\n"));
  const good = run(comments);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.equal(good.stderr, "");
});

test("複数行のコメントの中でも指示の位置を示し、構文解析の失敗を見逃さない", (t) => {
  const { put, run } = project(t);
  put("dev/block.ts", "/* 説明\n * @ts-ignore\n */\nexport const n = 1;");
  const block = run(comments);
  assert.equal(block.status, 1);
  assert.match(block.stderr, /dev\/block\.ts:2:4: @ts-ignore/);
  put("dev/block.ts", "export const = ;");
  const invalid = run(comments);
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /dev\/block\.ts を構文解析できません/);
});
