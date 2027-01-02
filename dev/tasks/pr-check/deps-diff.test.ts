import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { formatDiff, type Edge } from "./deps-diff.ts";

const KIT = join(import.meta.dirname, "../../..");

const files = {
  "package.json": '{"type":"module"}',
  "tsconfig.json": "{}",
  "src/source.ts": 'import type { Old } from "./old.ts";\nexport type Data = Old;\n',
  "src/old.ts": "export type Old = string;",
  "src/new.ts": "export type New = number;",
  "src/neighbor.ts": 'export type { Old } from "./old.ts";',
  "src/two-hops.ts": 'export type { Old } from "./neighbor.ts";',
};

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

function diff(cwd: string, base: string, head: string, kit = KIT, ...flags: string[]) {
  const result = spawnSync(process.execPath, [join(kit, "dev/tasks/pr-check/deps-diff.ts"), base, head, ...flags], {
    cwd, encoding: "utf8", timeout: 60_000,
  });
  assert.ifError(result.error);
  return result;
}

function checkDeps(t: TestContext, sources: Record<string, string>, kit = KIT) {
  const cwd = makeRepo({
    "package.json": files["package.json"],
    "tsconfig.json": files["tsconfig.json"],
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

test("コミットどうしの依存を型の import も含めて比べ、1 つ隣までを色付きの 2 つの図で示し、作業ツリーと index は変えない", (t) => {
  const dir = makeRepo({ ...files, "src/vendor.ts": 'export { readFile } from "node:fs";' });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "src/source.ts");
  writeFileSync(source, 'import type { New } from "./new.ts";\nexport type Data = New;\n');
  writeFileSync(join(dir, "src/vendor.ts"), 'export { Store } from "oxigraph";');
  git(dir, "add", ".");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "change");
  writeFileSync(source, "// staged edit\n");
  git(dir, "add", ".");
  writeFileSync(source, "// unstaged edit\n");
  writeFileSync(join(dir, "untracked"), "keep");
  const before = ["status --porcelain", "diff", "diff --cached", "rev-parse HEAD"].map((s) => git(dir, ...s.split(" ")));

  const result = diff(dir, "HEAD~1", "HEAD");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^増えた依存\nsrc\/source\.ts → src\/new\.ts\nsrc\/vendor\.ts → oxigraph\n\n消えた依存\nsrc\/source\.ts → src\/old\.ts\nsrc\/vendor\.ts → node:fs\n/);
  assert.equal(result.stdout.match(/flowchart LR/g)?.length, 2);
  assert.match(result.stdout, /変更前\n[\s\S]*stroke:#b91c1c[\s\S]*変更後\n[\s\S]*stroke:#15803d/);
  assert.match(result.stdout, /src\/neighbor\.ts/);
  const json = diff(dir, "HEAD~1", "HEAD", KIT, "--json");
  assert.equal(json.status, 0, json.stderr);
  const actual = JSON.parse(json.stdout) as { nodes: { id: string }[] };
  const external = actual.nodes[1].id;
  assert.match(external, /^oxigraph\//);
  assert.deepEqual(actual, {
    nodes: [
      { id: "node:fs", label: "node:fs", group: "Node.js 組み込み" },
      { id: external, label: "oxigraph", group: "パッケージ" },
      ...["neighbor", "new", "old", "source", "vendor"].map(name => ({ id: `src/${name}.ts`, label: `src/${name}.ts`, group: "src" })),
    ],
    edges: [
      { from: "src/neighbor.ts", to: "src/old.ts", change: "unchanged" },
      { from: "src/source.ts", to: "src/new.ts", change: "added" },
      { from: "src/source.ts", to: "src/old.ts", change: "removed" },
      { from: "src/vendor.ts", to: "node:fs", change: "removed" },
      { from: "src/vendor.ts", to: external, change: "added" },
    ],
  });
  assert.doesNotMatch(result.stdout, /two-hops/);
  assert.deepEqual(["status --porcelain", "diff", "diff --cached", "rev-parse HEAD"].map((s) => git(dir, ...s.split(" "))), before);
});

test("配布設定がないコミットと、別の場所にあるコミットも、手元の設定に頼らず比べる", t => {
  const dir = makeRepo(files);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "apm/config"), { recursive: true });
  const shared = join(dir, "apm/config/tsconfig.json");
  writeFileSync(shared, "{}");
  writeFileSync(join(dir, "tsconfig.json"), '{"extends":"./apm/config/tsconfig.json"}');
  git(dir, "add", ".");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "extend");
  // 配布設定を別のフォルダーに移しても、移す前のコミットと比べられる（#633）。
  mkdirSync(join(dir, "config"));
  git(dir, "mv", "apm/config/tsconfig.json", "config/tsconfig.json");
  writeFileSync(join(dir, "tsconfig.json"), '{"extends":"./config/tsconfig.json"}');
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qam", "move");
  writeFileSync(join(dir, "config/tsconfig.json"), '{"extends":"./missing.json"}');

  for (const base of ["HEAD~2", "HEAD^"]) {
    const result = diff(dir, base, "HEAD");
    assert.equal(result.status, 0, base + result.stderr);
    assert.equal(result.stdout.trim(), "依存の変化なし");
  }
});

test("依存が同じなら、「依存の変化なし」の 1 行か、空の JSON だけを出す", () => {
  const edges: Edge[] = [["src/source.ts", "src/old.ts"], ["src/neighbor.ts", "src/old.ts"]];
  assert.equal(formatDiff(edges, [...edges]), "依存の変化なし");
  assert.deepEqual(JSON.parse(formatDiff(edges, [...edges], "--json")), { nodes: [], edges: [] });
});

function copyKit(t: TestContext): string {
  const kit = mkdtempSync(join(tmpdir(), "whyline-cruise-kit-"));
  t.after(() => rmSync(kit, { recursive: true, force: true }));
  for (const dir of ["apm/config", "dev/tasks/pr-check"]) mkdirSync(join(kit, dir), { recursive: true });
  cpSync(join(KIT, "dev/modules/external"), join(kit, "dev/modules/external"), { recursive: true });
  for (const file of ["dev/tasks/pr-check/deps-diff.ts", ".dependency-cruiser.ts", "apm/config/dependency-cruiser.mts", "package.json"]) {
    copyFileSync(join(KIT, file), join(kit, file));
  }
  return kit;
}

test("TypeScript がなければ、JavaScript を読めても、check:deps と deps:diff の両方が落ちる", (t) => {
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
  const js = { "src/also.js": "export {};" };
  const dir = makeRepo({ ...files, ...js });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const result of [checkDeps(t, js, kit), diff(dir, "HEAD", "HEAD", kit)]) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /TypeScript を解析できません。.*mise run setup/);
    assert.equal(result.stdout, "");
  }
});

test("解析したモジュールが 0 件なら、「変化なし」と言わずに落ちる", (t) => {
  const dir = makeRepo(files);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const kit = copyKit(t);
  writeFileSync(join(kit, "apm/config/dependency-cruiser.mts"), 'export default { options: { includeOnly: "^no-such-folder/" } };');
  symlinkSync(join(KIT, "node_modules"), join(kit, "node_modules"), "dir");

  const result = diff(dir, "HEAD", "HEAD", kit);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /解析したモジュールが 0 件/);
  assert.equal(result.stdout, "");
});

test("パッケージの置き場所が違っても同じ名前で示し、図はフォルダーごとにまとめ、外部の先へは広げない", () => {
  const fixed: Edge[] = [
    ["src/unrelated.ts", "node:fs"], ["src/neighbor.ts", "src/source.ts"], ["src/neighbor.ts", "node:path"],
    ["src/kernel/data.ts", "src/source.ts"], ["src/tools/read.ts", "src/source.ts"], ["src/two-hops.ts", "src/neighbor.ts"],
  ];
  const graph = (target: string): Edge[] => [...fixed, ["src/source.ts", target]];
  const base = graph("node:fs");
  const head = graph("node_modules/oxigraph/node.js");
  const relocated = graph("/elsewhere/node_modules/oxigraph/node.js");
  const result = formatDiff(base, head);
  const [list, diagrams] = result.split("\n変更前\n");
  assert.equal(list, "増えた依存\nsrc/source.ts → oxigraph\n\n消えた依存\nsrc/source.ts → node:fs\n");
  const [before, after] = diagrams.split("\n変更後\n");
  function groups(diagram: string) {
    return Object.fromEntries([...diagram.matchAll(/^  subgraph g\d+\["([^"]+)"\]\n([\s\S]*?)^  end$/gm)]
      .map(([, group, body]) => [group, [...body.matchAll(/^    n\d+\["([^"]+)"\]$/gm)].map(([, label]) => label)]));
  }
  const internal = {
    src: ["src/neighbor.ts", "src/source.ts"],
    "src/kernel": ["src/kernel/data.ts"],
    "src/tools": ["src/tools/read.ts"],
  };
  assert.deepEqual(groups(before), { ...internal, "Node.js 組み込み": ["node:fs"] });
  assert.deepEqual(groups(after), { ...internal, "パッケージ": ["oxigraph"] });
  assert.doesNotMatch(diagrams, /node_modules|unrelated\.ts|node:path/);

  assert.equal(formatDiff(base, relocated), result);
  const json = formatDiff(base, head, "--json");
  assert.equal(formatDiff(base, relocated, "--json"), json);
  assert.doesNotMatch(json, /node_modules|unrelated\.ts|node:path|two-hops/);
  assert.match(json, /"id": "oxigraph\/[^"]+",\s+"label": "oxigraph",\s+"group": "パッケージ"/);
  assert.match(json, /"id": "node:fs",\s+"label": "node:fs",\s+"group": "Node.js 組み込み"/);
});

test("同じパッケージの別のファイルに変わったとき、JSON では 2 つを分けて示す", () => {
  const graph = (name: string): Edge[] => [["src/source.ts", "node_modules/fixture-pkg/" + name + ".js"]];
  const json = formatDiff(graph("old"), graph("new"), "--json");
  assert.deepEqual((JSON.parse(json) as { edges: unknown }).edges, [
    { from: "src/source.ts", to: "fixture-pkg/new.js", change: "added" },
    { from: "src/source.ts", to: "fixture-pkg/old.js", change: "removed" },
  ]);
});
