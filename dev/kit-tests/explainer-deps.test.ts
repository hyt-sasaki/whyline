import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { run as command } from "../../apm/.apm/skills/whyline-explainer/scripts/commands.ts";
import { deps } from "../../apm/.apm/skills/whyline-explainer/scripts/deps.ts";

function repository(t: TestContext, files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-explainer-deps-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=t", "-c", "user.email=t@example.invalid",
    "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
  const write = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };
  const commit = (files: Record<string, string>) => {
    write(files);
    git("add", "-A");
    git("commit", "-qm", "x");
  };
  git("init", "-q", "-b", "main");
  commit({ ".gitignore": "node_modules/\n", ...files });
  // コマンドは、動かした場所のリポジトリを読む。
  const cwd = process.cwd();
  process.chdir(dir);
  t.after(() => process.chdir(cwd));
  return { git, write, commit };
}

test("分かれた所からの import の変化を、ファイル、パッケージ、Node.js の機能に分けて出し、見つからない相手は書いてある文字で並べる", (t) => {
  const { git, write, commit } = repository(t, {
    "tsconfig.json": '{ "extends": ["@base/config/tsconfig.json"], // コメント\n "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
    "src/old.ts": "export type Old = string;",
    "src/new.ts": "export type New = number;",
    "src/main.ts": 'import type { Old } from "./old.ts"; export { readFile } from "fs"; import "./gone.ts"; export type M = Old;',
    "src/neighbor.ts": 'export * from "./old.ts"; import "node:path";',
    "src/two-hops.ts": 'export * from "./neighbor.ts";',
    "src/style.css": "",
    "src/icons/a.svg": "",
    "src/types.d.ts": "export type Shape = 1;",
    "src/view.js": "export const view = <p/>;",
    "lib/shared.ts": "export {};",
  });
  // 入れたパッケージの設定は、コミットにはない。
  write({ "node_modules/@base/config/tsconfig.json": "{}" });
  git("switch", "-qc", "topic");
  commit({
    "src/main.ts": `import type { New } from "./new.js"; import type { Data } from "@/new"; import "@/none"; import "./gone.ts"; import "./style.css?inline"; import "@/icons/a.svg?url"; import "@/icons/none.svg"; import type { Shape } from "./types";
      import "react/jsx-runtime"; import "@scope/name/deep"; import "../lib/shared"; export type M = New | Data;
      export const load = () => import("./view"); export type V = import("./late.ts").Late;`,
    "src/late.ts": "export type Late = string;",
    "src/tool.cjs": 'const { join } = require("path"); require(name);',
  });
  git("switch", "-q", "main");
  commit({ "src/other.ts": 'import "./new.ts";' });
  write({ "src/new.ts": "// 途中の変更" });
  const state = () => ["status --porcelain", "diff", "rev-parse HEAD"].map(args => git(...args.split(" ")));
  const before = state();

  const edge = (from: string, to: string, change: string, kind = "file") => ({ from: `src/${from}`, to, kind, change });
  assert.deepEqual(deps("main", "topic"), { edges: [
    edge("main.ts", "@scope/name", "added", "package"),
    edge("main.ts", "lib/shared.ts", "added"),
    edge("main.ts", "node:fs", "removed", "node"),
    edge("main.ts", "react", "added", "package"),
    edge("main.ts", "src/icons/a.svg", "added"),
    edge("main.ts", "src/late.ts", "added"),
    edge("main.ts", "src/new.ts", "added"),
    edge("main.ts", "src/old.ts", "removed"),
    edge("main.ts", "src/style.css", "added"),
    edge("main.ts", "src/types.d.ts", "added"),
    edge("main.ts", "src/view.js", "added"),
    edge("neighbor.ts", "src/old.ts", "unchanged"),
    edge("tool.cjs", "node:path", "added", "node"),
  ], unresolved: [
    { from: "src/main.ts", import: "./gone.ts", change: "unchanged" },
    { from: "src/main.ts", import: "@/icons/none.svg", change: "added" },
    { from: "src/main.ts", import: "@/none", change: "added" },
  ] });
  assert.deepEqual(state(), before);
});

test("JavaScript も TypeScript もない場所では、理由を付けて 0 件とし、--in で場所を替えると読む。図との照らし合わせは、通さずに止まる", async (t) => {
  const { commit } = repository(t, { "app/main.py": "import os" });
  commit({ "app/a.ts": 'import "./b.ts";', "app/b.ts": "" });
  const { edges, reason } = deps("HEAD~", "HEAD");
  assert.deepEqual(edges, []);
  assert.match(reason ?? "", /^src に JavaScript と TypeScript のファイルがありません。.*--in/);
  writeFileSync("explainer.html", "");
  for (const place of [[], ["--in", "ap"]]) {
    await assert.rejects(command(["check", "explainer.html", "--deps", "HEAD~", "HEAD", ...place]), /照らし合わせる依存がありません。.*--in.*--deps を付けずに/, place.join(" "));
  }
  for (const place of ["app", "./app/", "."]) {
    assert.deepEqual(deps("HEAD~", "HEAD", place).edges, [{ from: "app/a.ts", to: "app/b.ts", kind: "file", change: "added" }], place);
  }
});

test("構文、tsconfig.json、受け継ぐ設定、コミット、オプションを読めなければ、依存を 0 件とせずに止まる", async (t) => {
  const { commit } = repository(t, { "src/a.ts": 'import "./b.ts";' });
  assert.throws(() => deps("HEAD", "none"), /rev-parse/);
  for (const args of [["HEAD"], ["HEAD", "HEAD", "--in"], ["HEAD", "HEAD", "--all"], ["HEAD", "HEAD", "--toString", "x"]]) {
    await assert.rejects(command(["deps", ...args]), /使い方/, args.join(" "));
  }
  commit({ "src/b.ts": "import {" });
  assert.throws(() => deps("HEAD~", "HEAD"), /src\/b\.ts の構文を読めません/);
  commit({ "src/b.ts": "", "tsconfig.json": '{ "extends": "@base/config/tsconfig.json" }' });
  assert.throws(() => deps("HEAD~2", "HEAD"), /tsconfig\.json が extends で受け継ぐ設定.*@base\/config.*入れてから/);
  commit({ "tsconfig.json": "{" });
  assert.throws(() => deps("HEAD", "HEAD"), /tsconfig\.json を読めません/);
});
