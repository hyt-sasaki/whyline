import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test, type TestContext } from "node:test";
import { git } from "../../modules/external/git.ts";

const root = join(import.meta.dirname, "../../..");
const oxlint = "node_modules/oxlint/bin/oxlint";
const comments = join(import.meta.dirname, "check-lint-comments.ts");

function project(t: TestContext, withTsgolint = true) {
  const cwd = mkdtempSync(join(tmpdir(), "whyline-lint-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const file of ["package.json", "tsconfig.json", "apm/config/tsconfig.json"]) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    copyFileSync(join(root, file), join(cwd, file));
  }
  // Load our rule from the repository, so that it is not one of the files linted here.
  const plugin = "./dev/modules/external/test-title-lint.ts";
  const config = readFileSync(join(root, "oxlint.config.ts"), "utf8");
  assert.ok(config.includes(plugin));
  writeFileSync(join(cwd, "oxlint.config.ts"), config.replace(plugin, join(root, plugin)));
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
  return { cwd, put, run };
}

test("型を使う規則と correctness は見本ごとに指定の規則で落ち、直すと通る", (t) => {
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
    // any と書かなくても、JSON.parse の戻り値をそのまま使うと落ちる（#572）。
    ...[
      { rule: "argument", bad: "Number.parseInt(JSON.parse(text));", fixed: "Number.parseInt(JSON.parse(text) as string);" },
      { rule: "assignment", bad: "export const name: string = JSON.parse(text);", fixed: "export const name = JSON.parse(text) as string;" },
      { rule: "call", bad: "JSON.parse(text)();", fixed: "(JSON.parse(text) as () => void)();" },
      { rule: "member-access", bad: "export const kind = typeof JSON.parse(text).name;",
        fixed: "export const kind = typeof (JSON.parse(text) as { name: unknown }).name;" },
      { rule: "return", bad: "export const read = (): string => JSON.parse(text);", fixed: "export const read = () => JSON.parse(text) as string;" },
    ].map(({ rule, bad, fixed }) => ({
      file: `src/unsafe-${rule}.ts`, rule: `typescript(no-unsafe-${rule})`,
      bad: `declare const text: string;\n${bad}`, fixed: `declare const text: string;\n${fixed}`,
    })),
  ];
  // Batch the samples, but match each error to its own file as well as its rule.
  for (const { file, bad } of cases) put(file, bad);
  const bad = run(oxlint, "--format=json");
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  const { diagnostics } = JSON.parse(bad.stdout) as { diagnostics: { filename: string; code: string; severity: string }[] };
  assert.deepEqual(diagnostics.map(d => `${d.filename} ${d.code} ${d.severity}`).sort(),
    cases.map(({ file, rule }) => `${file} ${rule} error`).sort());

  for (const { file, fixed } of cases) put(file, fixed);
  put("dev/node.test.ts", `import { test, it, describe, suite } from "node:test";
    test("日本語", () => {}); it("日本語", () => {}); describe("日本語", () => {}); suite("日本語", () => {});`);
  const fixed = run(oxlint, "--format=json");
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  const report = JSON.parse(fixed.stdout) as { diagnostics: unknown[]; number_of_files: number };
  assert.deepEqual(report.diagnostics, []);
  assert.equal(report.number_of_files, cases.length + 1);
});

test("一覧の外からの GitHub API の import は型、再 export、動的 import も直し方つきで拒む", (t) => {
  const { put, run } = project(t);
  put("dev/modules/github/api.ts", "export type Api = string; export const github = 1;");
  put("dev/modules/github/issues.ts", 'export { github as listIssues } from "../github/api.ts";');
  const allowed = ["dev/run.test.ts", "dev/nested/run.test.ts"];
  for (const file of allowed) {
    const dir = dirname(file) === "dev" ? "." : "..";
    put(file, `export { github } from "${dir}/modules/github/api.ts";`);
  }
  const cases = [
    ["dev/tasks/dashboard/data.ts", 'export { github } from "../../modules/github/api.ts";'],
    ["dev/tasks/roadmap-issue/issue.ts", 'export { github } from "../../modules/github/api.ts";'],
    ...["weekly-viewpoints", "metrics", "artifacts-put", "autolinks-apply", "body-check"]
      .map(name => [`dev/${name}.ts`, 'export { github } from "./modules/github/api.ts";']),
    ["dev/other.ts", 'import { github } from "./modules/github/api.ts"; export { github };'],
    ["dev/nested/type.ts", 'import type { Api } from "../modules/github/api.ts"; export type { Api };'],
    ["src/reexport.ts", 'export * from "../dev/modules/github/api.ts";'],
    ["acceptance/run.test.ts", 'export const load = () => import("../dev/modules/github/api.ts");'],
  ];
  for (const [file, source] of cases) put(file, source);
  const bad = run(oxlint, "--format=json");
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  const { diagnostics } = JSON.parse(bad.stdout) as { diagnostics: { filename: string; code: string; severity: string; help: string }[] };
  assert.deepEqual(diagnostics.map(d => d.filename).sort(), cases.map(([file]) => file).sort());
  for (const d of diagnostics) {
    assert.equal(d.code, "eslint(no-restricted-imports)");
    assert.equal(d.severity, "error");
    assert.equal(d.help, "dev/modules/github/ に用途の名前の関数を足し、それを import する。--suppress-all は使わない");
  }

  for (const [file] of cases) {
    const dir = relative(dirname(file), "dev/modules").replace(/^(?!\.)/, "./");
    put(file, `export { listIssues } from "${dir}/github/issues.ts";`);
  }
  const fixed = run(oxlint, "--format=json");
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.equal((JSON.parse(fixed.stdout) as { number_of_files: number }).number_of_files, allowed.length + cases.length + 2);
});

test("日本語のない題名は書き方ごとに直し方つきで落ち、正規表現と変数の題名は通る", (t) => {
  const { put, run } = project(t);
  const start = 'import { test } from "node:test";\nconst name = "x";\n';
  const bad = ['test("a", () => {});', "test(`a ${name}`, () => {});", 'test("a " + name, () => {});',
    'test("b", (t) => t.test("c", () => {}));', 'const body = () => {};\ntest("d", body);'];
  put("dev/title.test.ts", start + bad.join("\n"));
  const failed = run(oxlint, "--format=json");
  assert.equal(failed.status, 1, failed.stdout + failed.stderr);
  const { diagnostics } = JSON.parse(failed.stdout) as { diagnostics: { code: string; message: string }[] };
  assert.equal(diagnostics.length, bad.length + 1);
  for (const { code, message } of diagnostics) {
    assert.equal(code, "whyline(japanese-test-title)");
    assert.match(message, /日本語で「どんなとき、どうなるか」に書き直す/);
  }
  put("dev/title.test.ts", start + 'test(name, () => {});\ntest(`${name} があると、止まる`, () => {});\nexport const ok = /a/.test("a");');
  const fixed = run(oxlint, "--format=json");
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
});

const suppressions = "oxlint-suppressions.json";

function compareSuppressions(cwd: string, base?: string) {
  const result = spawnSync(process.execPath, [join(import.meta.dirname, "check-lint-suppressions.ts")], {
    cwd, encoding: "utf8", timeout: 30_000, env: { ...process.env, CHECK_BASE: base },
  });
  assert.ifError(result.error);
  return result;
}

function saveList(cwd: string) {
  git(cwd, "init", "-q", "-b", "main", "--template=");
  const commit = (...args: string[]) => git(cwd, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", ...args);
  commit("-qm", "without list", "--allow-empty");
  git(cwd, "add", suppressions);
  commit("-qm", "base");
}

test("既存の直接 import だけを許し、新規・2 つ目・削除を検出する。一覧と一緒の改名は通る", t => {
  const { cwd, put, run } = project(t);
  const file = "dev/tasks/dashboard/data.ts";
  const source = 'import { github } from "../../modules/github/api.ts"; export { github };';
  put("dev/modules/github/api.ts", "export const github = 1; export type Api = string;");
  put(file, source);
  function lint(status: number, ...args: string[]) {
    const result = run(oxlint, "--format=default", ...args);
    const output = result.stdout + result.stderr;
    assert.equal(result.status, status, output);
    return output;
  }
  lint(0, "--suppress-all");
  const original = readFileSync(join(cwd, suppressions), "utf8");
  saveList(cwd);
  lint(0);

  const extra = "dev/modules/roadmap/extra.ts";
  put(extra, source);
  const added = lint(1);
  assert.ok(added.includes(extra));
  assert.match(added, /dev\/modules\/github\/ に用途の名前の関数を足し、それを import する/);
  rmSync(join(cwd, extra));

  put(file, source + '\nimport type { Api } from "../../modules/github/api.ts"; export type { Api };');
  assert.match(lint(1), /no-restricted-imports/);
  lint(0, "--suppress-all");
  lint(0);
  const increased = compareSuppressions(cwd);
  assert.equal(increased.status, 1, increased.stderr);
  assert.match(increased.stderr, /1 件から 2 件/);
  assert.match(increased.stderr, /--suppress-all は使わず/);
  assert.match(increased.stderr, /mise run check:lint が示す直し方に従って/);

  put(suppressions, original);
  put(file, "export const ok = 1;");
  assert.match(lint(1), /--prune-suppressions/);
  lint(0, "--prune-suppressions");
  lint(0);
  assert.equal(compareSuppressions(cwd).status, 0);

  put(file, source);
  const renamed = "dev/tasks/dashboard/renamed.ts";
  renameSync(join(cwd, file), join(cwd, renamed));
  put(suppressions, original.replace(file, renamed));
  lint(0);
  assert.equal(compareSuppressions(cwd).status, 0);
});

test("全ファイル・全規則の合計だけを比べ、比較元に一覧がなければ比べない", t => {
  const { cwd, put } = project(t);
  const list = (a: number, b: number) => JSON.stringify({
    "a.ts": { one: { count: a }, two: { count: b } }, "b.ts": { one: { count: 1 } },
  });
  put(suppressions, list(2, 1));
  saveList(cwd);
  put(suppressions, list(1, 3));
  assert.equal(compareSuppressions(cwd, "HEAD^").status, 0);
  const increased = compareSuppressions(cwd);
  assert.equal(increased.status, 1, increased.stderr);
  assert.match(increased.stderr, /4 件から 5 件/);
  put(suppressions, list(1, 2));
  assert.equal(compareSuppressions(cwd).status, 0);
  assert.equal(compareSuppressions(cwd, "missing").status, 2);
  put(suppressions, list(3, -1));
  assert.equal(compareSuppressions(cwd).status, 2);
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
