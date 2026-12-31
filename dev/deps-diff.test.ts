import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { formatDiff, type Edge } from "./deps-diff.ts";

const KIT = join(import.meta.dirname, "..");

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
  const result = spawnSync(process.execPath, [join(kit, "dev/deps-diff.ts"), base, head, ...flags], {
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
    "dev/tool.ts": "export {};",
    ...sources,
  });
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [join(kit, ".dependency-cruiser.mjs")], {
    cwd, encoding: "utf8", timeout: 60_000,
  });
  assert.ifError(result.error);
  return result;
}

test("check:deps allows main → tools → kernel", (t) => {
  const result = checkDeps(t, {});
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /2 dependencies cruised/);
});

test("check:deps allows imports in both directions between dev folders without a file cycle", (t) => {
  const result = checkDeps(t, {
    "dev/a/start.ts": 'import "../b/read.ts";',
    "dev/b/read.ts": 'import "../a/data.ts";',
    "dev/a/data.ts": "export {};",
  });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /4 dependencies cruised/);
});

test("check:deps fails when dev files are referenced but none are analyzed", (t) => {
  const kit = copyKit(t);
  symlinkSync(join(KIT, "node_modules"), join(kit, "node_modules"), "dir");
  const options = { tsConfig: { fileName: "tsconfig.json" }, tsPreCompilationDeps: true, doNotFollow: { path: "^dev/" } };
  writeFileSync(join(kit, "config/dependency-cruiser.cjs"), "module.exports = " + JSON.stringify({ options }));
  const result = checkDeps(t, { "src/main.ts": 'import "../dev/tool.ts";' }, kit);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /解析したモジュールが 0 件です。dev\//);
  assert.equal(result.stdout, "");
});

for (const [name, sources, rule, fix] of [
  ["a type import from kernel to tools", {
    "src/kernel/a.ts": 'import type { Data } from "../tools/read.ts"; export type A = Data;',
  }, "kernel-independence", "共通の型や処理を src/kernel/ に移して"],
  ["an import from kernel to main", {
    "src/kernel/a.ts": 'import "../main.ts";',
  }, "kernel-independence", "共通の型や処理を src/kernel/ に移して"],
  ["a dynamic import between tools", {
    "src/tools/a.ts": 'export const load = () => import("./read.ts");',
  }, "independent-tools", "共通の処理を src/kernel/ に移して"],
  ["a cycle inside kernel", {
    "src/kernel/a.ts": 'import "./b.ts";',
    "src/kernel/b.ts": 'import "./a.ts";',
  }, "no-cycles", "共通部分を src/kernel/ の別のファイルに移し"],
  ["a cycle inside dev", {
    "dev/a.ts": 'import "./b.ts";',
    "dev/b.ts": 'import "./a.ts";',
  }, "no-dev-cycles", "共通部分を dev/ の別のファイルに分け"],
  ["a cycle of type imports inside dev", {
    "dev/a.ts": 'import type { B } from "./b.ts"; export type A = { b: B };',
    "dev/b.ts": 'import type { A } from "./a.ts"; export type B = { a: A };',
  }, "no-dev-cycles", "共通部分を dev/ の別のファイルに分け"],
] as const) {
  test("check:deps rejects " + name + " and suggests a fix", (t) => {
    const { status, stdout, stderr } = checkDeps(t, sources);
    assert.equal(status, 1, stderr + stdout);
    assert.ok(stdout.includes(rule), stdout);
    assert.ok(stdout.includes(fix), stdout);
    for (const file of Object.keys(sources)) assert.ok(stdout.includes(file), stdout);
  });
}

test("check:deps still fails when the error count wraps to a zero exit code", (t) => {
  const sources = Object.fromEntries(Array.from({ length: 256 }, (_, i) =>
    [`src/kernel/file${i}.ts`, 'import "../main.ts";']));
  const { status, stdout, stderr } = checkDeps(t, sources);
  assert.equal(status, 1, stderr);
  assert.equal(stdout.match(/kernel-independence/g)?.length, 256);
});

test("compares committed type imports, colors both diagrams, and stops at one hop without changing worktree or index", (t) => {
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
  const actual = JSON.parse(json.stdout);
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

test("配布設定がない旧コミットと配布設定を継承するコミットを、手元の設定に頼らず比べる", t => {
  const dir = makeRepo(files);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "config"));
  const shared = join(dir, "config/tsconfig.json");
  writeFileSync(shared, "{}");
  writeFileSync(join(dir, "tsconfig.json"), '{"extends":"./config/tsconfig.json"}');
  git(dir, "add", ".");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "extend");
  writeFileSync(shared, '{"extends":"./missing.json"}');

  const result = diff(dir, "HEAD^", "HEAD");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "依存の変化なし");
});

test("identical dependency lists give only the no-change line or an empty graph", () => {
  const edges: Edge[] = [["src/source.ts", "src/old.ts"], ["src/neighbor.ts", "src/old.ts"]];
  assert.equal(formatDiff(edges, [...edges]), "依存の変化なし");
  assert.deepEqual(JSON.parse(formatDiff(edges, [...edges], "--json")), { nodes: [], edges: [] });
});

function copyKit(t: TestContext): string {
  const kit = mkdtempSync(join(tmpdir(), "whyline-cruise-kit-"));
  t.after(() => rmSync(kit, { recursive: true, force: true }));
  mkdirSync(join(kit, "config"));
  cpSync(join(KIT, "dev/external"), join(kit, "dev/external"), { recursive: true });
  for (const file of ["dev/deps-diff.ts", ".dependency-cruiser.mjs", "config/dependency-cruiser.cjs", "package.json"]) {
    copyFileSync(join(KIT, file), join(kit, file));
  }
  return kit;
}

test("both commands fail without TypeScript even if a JavaScript module can be read", (t) => {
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

test("zero analyzed modules fail without reporting a no-change graph", (t) => {
  const dir = makeRepo(files);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const kit = copyKit(t);
  writeFileSync(join(kit, "config/dependency-cruiser.cjs"), 'module.exports = { options: { includeOnly: "^no-such-folder/" } };');
  symlinkSync(join(KIT, "node_modules"), join(kit, "node_modules"), "dir");

  const result = diff(dir, "HEAD", "HEAD", kit);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /解析したモジュールが 0 件/);
  assert.equal(result.stdout, "");
});

test("the list keeps stable external names and the diagrams group nodes without expanding from externals", () => {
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

test("JSON keeps two subpaths separate when they have the same package label", () => {
  const graph = (name: string): Edge[] => [["src/source.ts", "node_modules/fixture-pkg/" + name + ".js"]];
  const json = formatDiff(graph("old"), graph("new"), "--json");
  assert.deepEqual(JSON.parse(json).edges, [
    { from: "src/source.ts", to: "fixture-pkg/new.js", change: "added" },
    { from: "src/source.ts", to: "fixture-pkg/old.js", change: "removed" },
  ]);
});
