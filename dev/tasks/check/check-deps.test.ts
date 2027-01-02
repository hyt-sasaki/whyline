import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

const KIT = join(import.meta.dirname, "../../..");

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function makeRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "whyline-deps-test-"));
  for (const [path, contents] of Object.entries(files)) {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, contents);
  }
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "init");
  return dir;
}

function checkDeps(t: TestContext, sources: Record<string, string>, kit = KIT) {
  const cwd = makeRepo({
    "package.json": '{"type":"module"}',
    "tsconfig.json": "{}",
    "src/main.ts": 'import "./tools/read.ts";',
    "src/tools/read.ts": 'export type { Data } from "../kernel/data.ts";',
    "src/kernel/data.ts": "export type Data = string;",
    "dev/modules/external/tool.ts": "export {};",
    "acceptance/run.ts": "export {};",
    ".github/workflows/run.ts": "export {};",
    ...sources,
  });
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [join(kit, ".dependency-cruiser.ts")], {
    cwd, encoding: "utf8", timeout: 60_000,
  });
  assert.ifError(result.error);
  return result;
}

test("main → tools → kernel の向きの依存は、check:deps に通る", (t) => {
  const result = checkDeps(t, {});
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /2 dependencies cruised/);
});

test("フォルダーが一周して使い合えば、テストや型だけでも check:deps で落ち、一周に入る import だけを向きごとに示す", (t) => {
  const { status, stdout, stderr } = checkDeps(t, {
    // テストからの import だけで一周する。
    "dev/modules/github/a.test.ts": 'import "../w/public.ts";',
    "dev/modules/w/a.test.ts": 'import "../github/b.ts"; import "../external/tool.ts";',
    "dev/modules/github/b.ts": "export {};",
    "dev/modules/w/public.ts": "export {};",
    // 3 つで一周する。型だけの import と動的 import を含む。
    "dev/modules/x/a.ts": 'import type { Y } from "../y/public.ts"; export type X = Y;',
    "dev/modules/y/public.ts": 'export type Y = string; export const load = () => import("../z/public.ts");',
    "dev/modules/z/public.ts": 'import "../x/public.ts";',
    "dev/modules/x/public.ts": 'import "./e.ts"; import "../external/tool.ts";',
    "dev/modules/x/e.ts": "export {};",
    // 親と子で一周する。
    ".github/workflows/up.ts": 'import "./parts/part.ts";',
    ".github/workflows/parts/part.ts": 'import "../run.ts";',
    // ルート直下の設定ファイルとの往復は数えない。
    "tool.config.ts": 'import "./dev/modules/external/tool.ts";',
    "dev/modules/external/config.ts": 'import "../../../tool.config.ts";',
  });
  assert.equal(status, 1, stderr);
  assert.match(stdout, /例外は足さない/);
  // 文は写さず、フォルダーとファイルの名前だけを比べる。
  const names = stdout.split("\n").map((line) => line.replace(/^.*：/, "")).filter((line) => line.includes("/"));
  assert.deepEqual(names, [
    ".github/workflows、.github/workflows/parts",
    "  .github/workflows → .github/workflows/parts", "    .github/workflows/up.ts → .github/workflows/parts/part.ts",
    "  .github/workflows/parts → .github/workflows", "    .github/workflows/parts/part.ts → .github/workflows/run.ts",
    "dev/modules/github、dev/modules/w",
    "  dev/modules/github → dev/modules/w", "    dev/modules/github/a.test.ts → dev/modules/w/public.ts",
    "  dev/modules/w → dev/modules/github", "    dev/modules/w/a.test.ts → dev/modules/github/b.ts",
    "dev/modules/x、dev/modules/y、dev/modules/z",
    "  dev/modules/x → dev/modules/y", "    dev/modules/x/a.ts → dev/modules/y/public.ts",
    "  dev/modules/y → dev/modules/z", "    dev/modules/y/public.ts → dev/modules/z/public.ts",
    "  dev/modules/z → dev/modules/x", "    dev/modules/z/public.ts → dev/modules/x/public.ts",
  ]);
  assert.doesNotMatch(stdout, /no dependency violations/);
});

test("src/ のほかを 1 つも解析できなければ、参照があっても check:deps は落ちる", (t) => {
  const kit = copyKit(t);
  symlinkSync(join(KIT, "node_modules"), join(kit, "node_modules"), "dir");
  const options = { tsConfig: { fileName: "tsconfig.json" }, tsPreCompilationDeps: true, doNotFollow: { path: "^(?!src/)" } };
  writeFileSync(join(kit, "apm/config/dependency-cruiser.mts"), "export default " + JSON.stringify({ options }));
  const result = checkDeps(t, { "src/main.ts": 'import "../dev/tool.ts";' }, kit);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /解析したモジュールが 0 件です。dev\/、acceptance\/、\.github\/workflows\/ と/);
  assert.equal(result.stdout, "");
});

for (const [name, sources, rule, fix] of [
  ["kernel から tools への型の import", {
    "src/kernel/a.ts": 'import type { Data } from "../tools/read.ts"; export type A = Data;',
  }, "from-src/kernel/", "src/kernel/ から使ってよいのは src/external/。両方で使う処理は"],
  ["kernel から main への import", {
    "src/kernel/a.ts": 'import "../main.ts";',
  }, "from-src/kernel/", "src/kernel/ から使ってよいのは src/external/。両方で使う処理は"],
  ["tools どうしの動的 import", {
    "src/tools/a.ts": 'export const load = () => import("./read.ts");',
  }, "independent-tools", "共通の処理を src/kernel/ に移して"],
  ["kernel の中の循環", {
    "src/kernel/a.ts": 'import "./b.ts";',
    "src/kernel/b.ts": 'import "./a.ts";',
  }, "no-cycles", "共通部分を src/kernel/ の別のファイルに移し"],
  ["dev の中の循環", {
    "dev/a.ts": 'import "./b.ts";',
    "dev/b.ts": 'import "./a.ts";',
  }, "no-dev-cycles", "共通部分を dev/ の別のファイルに分け"],
  ["dev の中の型の import の循環", {
    "dev/a.ts": 'import type { B } from "./b.ts"; export type A = { b: B };',
    "dev/b.ts": 'import type { A } from "./a.ts"; export type B = { a: A };',
  }, "no-dev-cycles", "共通部分を dev/ の別のファイルに分け"],
] as const) {
  test(`${name}は、check:deps で落ち、直し方を示す`, (t) => {
    const { status, stdout, stderr } = checkDeps(t, sources);
    assert.equal(status, 1, stderr + stdout);
    assert.ok(stdout.includes(rule), stdout);
    assert.ok(stdout.includes(fix), stdout);
    for (const file of Object.keys(sources)) assert.ok(stdout.includes(file), stdout);
  });
}

test("違反が 256 件あり、件数をそのまま終了コードにすると 0 になるときも、check:deps は落ちる", (t) => {
  const sources = Object.fromEntries(Array.from({ length: 256 }, (_, i) =>
    [`src/kernel/file${i}.ts`, 'import "../main.ts";']));
  const { status, stdout, stderr } = checkDeps(t, sources);
  assert.equal(status, 1, stderr);
  assert.equal(stdout.match(/from-src\/kernel\//g)?.length, 256);
});

function copyKit(t: TestContext): string {
  const kit = mkdtempSync(join(tmpdir(), "whyline-cruise-kit-"));
  t.after(() => rmSync(kit, { recursive: true, force: true }));
  mkdirSync(join(kit, "apm/config"), { recursive: true });
  cpSync(join(KIT, "dev/modules/external"), join(kit, "dev/modules/external"), { recursive: true });
  for (const file of [".dependency-cruiser.ts", "apm/config/dependency-cruiser.mts", "package.json"]) {
    copyFileSync(join(KIT, file), join(kit, file));
  }
  return kit;
}

test("TypeScript がなければ、JavaScript を読めても、check:deps は落ちる", (t) => {
  const kit = copyKit(t);
  const modules = join(kit, "node_modules");
  mkdirSync(modules);
  // Resolve TypeScript from the isolated copy of dependency-cruiser.
  for (const entry of readdirSync(join(KIT, "node_modules"))) {
    const source = join(KIT, "node_modules", entry);
    const target = join(modules, entry);
    if (entry === "dependency-cruiser") cpSync(source, target, { recursive: true });
    else if (entry !== "typescript") symlinkSync(source, target, "dir");
  }
  const result = checkDeps(t, { "src/also.js": "export {};" }, kit);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /TypeScript を解析できません。.*mise run setup/);
  assert.equal(result.stdout, "");
});
