// Helpers for the acceptance tests of the kit's config/: a product that loads the kit's settings,
// starting from the passing sample in fixtures/project.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { KIT, makeRepo } from "./run.ts";

/** The thin files a product has: each one only loads the kit's settings (DEC-3cs0). */
const LOADERS = {
  "package.json": `{ "name": "sample", "private": true, "type": "module" }\n`,
  ".dependency-cruiser.cjs": `module.exports = { extends: "@whyline/kit/config/dependency-cruiser.cjs" };\n`,
  "oxlint.config.ts": `export { default } from "@whyline/kit/config/oxlint.mjs";\n`,
  "tsconfig.json": `{ "extends": "@whyline/kit/config/tsconfig.json", "include": ["src"] }\n`,
};

/** Write a file with a string, or remove a file or folder with null. */
export type Changes = Record<string, string | null>;

export function product(t: TestContext, changes: Changes = {}): string {
  const dir = makeRepo(LOADERS, { git: false });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(KIT, "fixtures/project"), dir, { recursive: true });
  const modules = join(dir, "node_modules");
  mkdirSync(modules);
  for (const name of readdirSync(join(KIT, "node_modules"))) {
    if (name !== "@whyline") symlinkSync(join(KIT, "node_modules", name), join(modules, name));
  }
  // A copy, as in an installed kit: the rest of this repository is not there to lean on.
  cpSync(join(KIT, "config"), join(modules, "@whyline/kit/config"), { recursive: true });
  for (const [file, body] of Object.entries(changes)) {
    if (body === null) {
      rmSync(join(dir, file), { recursive: true, force: true });
    } else {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), body);
    }
  }
  return dir;
}

function run(dir: string, tool: string, args: string[], nodeArgs: string[] = []) {
  const r = spawnSync(process.execPath, [...nodeArgs, join("node_modules", tool), ...args], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  assert.ifError(r.error);
  return { status: r.status, out: r.stdout, all: `${r.stdout}\n${r.stderr}` };
}

type Cruise = {
  summary: {
    violations: { from: string; to: string; rule: { name: string; severity: string } }[];
    ruleSetUsed?: { forbidden?: { name?: string; comment?: string }[] };
  };
};

/** `from -> to` of every dependency the kit's settings reject. Each broken rule has to say how to fix it. */
export function badDependencies(dir: string): string[] {
  const { out, all } = run(dir, "dependency-cruiser/bin/dependency-cruiser.mjs", ["--output-type", "json", "src"]);
  const { summary } = JSON.parse(out || assert.fail(all)) as Cruise;
  for (const { rule } of summary.violations) {
    assert.equal(rule.severity, "error", rule.name);
    assert.ok(summary.ruleSetUsed?.forbidden?.find(({ name }) => name === rule.name)?.comment, `${rule.name} has no comment`);
  }
  return [...new Set(summary.violations.map(({ from, to }) => `${from} -> ${to}`))].sort();
}

/** The plain run a product's check uses: non-zero when a dependency is rejected or nothing was analysed. */
export const cruise = (dir: string, ...nodeArgs: string[]) =>
  run(dir, "dependency-cruiser/bin/dependency-cruiser.mjs", ["src"], nodeArgs);

/** `file rule` of every error the kit's lint settings report. */
export function lintErrors(dir: string): string[] {
  const { status, out, all } = run(dir, "oxlint/bin/oxlint", ["--format=json", "src"]);
  const { diagnostics } = JSON.parse(out || assert.fail(all)) as { diagnostics: { filename: string; code: string; severity: string }[] };
  const errors = diagnostics.filter(({ severity }) => severity === "error").map(({ filename, code }) => `${filename} ${code}`);
  assert.equal(status, errors.length ? 1 : 0, all);
  return errors.sort();
}

export const typeCheck = (dir: string) => run(dir, "typescript/bin/tsc", ["-p", "."]);
