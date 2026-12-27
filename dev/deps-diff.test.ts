import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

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
] as const) {
  test("check:deps rejects " + name + " and suggests a fix", (t) => {
    const { status, stdout, stderr } = checkDeps(t, sources);
    assert.equal(status, 1, stderr + stdout);
    assert.ok(stdout.includes(rule), stdout);
    assert.ok(stdout.includes(fix), stdout);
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
  const dir = makeRepo(files);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "src/source.ts");
  writeFileSync(source, 'import type { New } from "./new.ts";\nexport type Data = New;\n');
  git(dir, "add", ".");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "change");
  writeFileSync(source, "// staged edit\n");
  git(dir, "add", ".");
  writeFileSync(source, "// unstaged edit\n");
  writeFileSync(join(dir, "untracked"), "keep");
  const before = ["status --porcelain", "diff", "diff --cached", "rev-parse HEAD"].map((s) => git(dir, ...s.split(" ")));

  const result = diff(dir, "HEAD~1", "HEAD");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^増えた依存\nsrc\/source\.ts → src\/new\.ts\n\n消えた依存\nsrc\/source\.ts → src\/old\.ts\n/);
  assert.equal(result.stdout.match(/flowchart LR/g)?.length, 2);
  assert.match(result.stdout, /変更前\n[\s\S]*stroke:#b91c1c[\s\S]*変更後\n[\s\S]*stroke:#15803d/);
  assert.match(result.stdout, /src\/neighbor\.ts/);
  const json = diff(dir, "HEAD~1", "HEAD", KIT, "--json");
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), {
    nodes: ["neighbor", "new", "old", "source"].map((name) => ({ id: `src/${name}.ts`, label: `src/${name}.ts`, group: "src" })),
    edges: [
      { from: "src/neighbor.ts", to: "src/old.ts", change: "unchanged" },
      { from: "src/source.ts", to: "src/new.ts", change: "added" },
      { from: "src/source.ts", to: "src/old.ts", change: "removed" },
    ],
  });
  assert.doesNotMatch(result.stdout, /two-hops/);
  assert.deepEqual(["status --porcelain", "diff", "diff --cached", "rev-parse HEAD"].map((s) => git(dir, ...s.split(" "))), before);
});

test("different commits with the same graph print only the no-change line", (t) => {
  const dir = makeRepo(files);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "--allow-empty", "-qm", "no edge changes");
  const result = diff(dir, "HEAD~1", "HEAD");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "依存の変化なし\n");
  const json = diff(dir, "HEAD~1", "HEAD", KIT, "--json");
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { nodes: [], edges: [] });
});

function copyKit(t: TestContext): string {
  const kit = mkdtempSync(join(tmpdir(), "whyline-cruise-kit-"));
  t.after(() => rmSync(kit, { recursive: true, force: true }));
  mkdirSync(join(kit, "dev"));
  mkdirSync(join(kit, "config"));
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

test("the list keeps stable external names and the diagrams group nodes without expanding from externals", (t) => {
  const initial = {
    ...files,
    "src/source.ts": 'import fs from "node:fs";\nexport { fs };',
    "src/unrelated.ts": 'export { readFile } from "node:fs";',
    "src/neighbor.ts": 'export { fs } from "./source.ts";\nexport { dirname } from "node:path";',
    "src/kernel/data.ts": 'export { fs } from "../source.ts";',
    "src/tools/read.ts": 'export { fs } from "../source.ts";',
  };
  const dir = makeRepo(initial);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "src/source.ts"), 'export { Store } from "oxigraph";');
  git(dir, "add", ".");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "external switch");

  const result = diff(dir, "HEAD~1", "HEAD");
  assert.equal(result.status, 0, result.stderr);
  const [list, diagrams] = result.stdout.split("\n変更前\n");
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

  const kit = copyKit(t);
  const modules = join(kit, "node_modules");
  mkdirSync(modules);
  for (const entry of readdirSync(join(KIT, "node_modules"))) {
    const source = join(KIT, "node_modules", entry);
    const target = join(modules, entry);
    if (entry === "oxigraph") cpSync(source, target, { recursive: true });
    else symlinkSync(source, target, "dir");
  }
  const relocated = diff(dir, "HEAD~1", "HEAD", kit);
  assert.equal(relocated.status, 0, relocated.stderr);
  assert.equal(relocated.stdout, result.stdout);
  const json = diff(dir, "HEAD~1", "HEAD", KIT, "--json");
  const relocatedJson = diff(dir, "HEAD~1", "HEAD", kit, "--json");
  assert.equal(json.status, 0, json.stderr);
  assert.equal(relocatedJson.status, 0, relocatedJson.stderr);
  assert.equal(relocatedJson.stdout, json.stdout);
  assert.doesNotMatch(json.stdout, /node_modules|unrelated\.ts|node:path/);
  assert.match(json.stdout, /"id": "oxigraph\/[^"]+",\s+"label": "oxigraph",\s+"group": "パッケージ"/);
  assert.match(json.stdout, /"id": "node:fs",\s+"label": "node:fs",\s+"group": "Node.js 組み込み"/);

});


test("JSON keeps two subpaths separate when they have the same package label", (t) => {
  const kit = copyKit(t);
  const modules = join(kit, "node_modules");
  mkdirSync(modules);
  for (const entry of readdirSync(join(KIT, "node_modules"))) {
    symlinkSync(join(KIT, "node_modules", entry), join(modules, entry), "dir");
  }
  const pkg = join(modules, "fixture-pkg");
  mkdirSync(pkg);
  writeFileSync(join(pkg, "package.json"), '{"type":"module","exports":{"./old":"./old.js","./new":"./new.js"}}');
  for (const name of ["old", "new"]) writeFileSync(join(pkg, name + ".js"), "export const value = 1;");
  const dir = makeRepo({ ...files, "src/source.ts": 'export { value } from "fixture-pkg/old";' });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "src/source.ts"), 'export { value } from "fixture-pkg/new";');
  git(dir, "add", ".");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "switch subpath");
  const json = diff(dir, "HEAD~1", "HEAD", kit, "--json");
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout).edges, [
    { from: "src/source.ts", to: "fixture-pkg/new.js", change: "added" },
    { from: "src/source.ts", to: "fixture-pkg/old.js", change: "removed" },
  ]);
});
