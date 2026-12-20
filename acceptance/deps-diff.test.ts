import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { KIT, makeRepo } from "./run.ts";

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

function diff(cwd: string, base: string, head: string, kit = KIT) {
  const result = spawnSync(process.execPath, [join(kit, "src/deps-diff.ts"), base, head], {
    cwd, encoding: "utf8", timeout: 60_000,
  });
  assert.ifError(result.error);
  return result;
}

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
});

test("zero analyzed modules fail without reporting a no-change graph", (t) => {
  const dir = makeRepo(files);
  const kit = mkdtempSync(join(tmpdir(), "whyline-zero-cruise-"));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(kit, { recursive: true, force: true });
  });
  mkdirSync(join(kit, "src"));
  mkdirSync(join(kit, "config"));
  copyFileSync(join(KIT, "src/deps-diff.ts"), join(kit, "src/deps-diff.ts"));
  writeFileSync(join(kit, "package.json"), files["package.json"]);
  writeFileSync(join(kit, "config/dependency-cruiser.cjs"), 'module.exports = { options: { includeOnly: "^no-such-folder/" } };');
  symlinkSync(join(KIT, "node_modules"), join(kit, "node_modules"), "dir");

  const result = diff(dir, "HEAD", "HEAD", kit);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /解析したモジュールが 0 件/);
  assert.equal(result.stdout, "");
});
