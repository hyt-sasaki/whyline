// Helpers for the acceptance tests of the 3-layer sample in config/: a product that loads the kit's settings,
// starting from the passing sample in fixtures/project.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { KIT, makeRepo } from "./run.ts";

/** The files a product writes to use the settings: each one loads them, and says which folders have the 3 layers. */
export const loaders = (...folders: string[]) => ({
  ".dependency-cruiser.ts": `import layers from "@whyline/kit/config/layers/dependency-cruiser.mjs";\n\nexport default await layers(${JSON.stringify(folders)});\n`,
  "oxlint.config.ts": `import layers from "@whyline/kit/config/layers/oxlint.mjs";\n\nexport default layers(${JSON.stringify(folders)});\n`,
});
const PRODUCT = {
  "package.json": `{ "name": "sample", "private": true, "type": "module" }\n`,
  "tsconfig.json": `{ "extends": "@whyline/kit/config/tsconfig.json", "include": ["src"] }\n`,
};

/** The settings the npm package has. A file that is missing from package.json "files" is not there for a product. */
let shipped: { root: string; files: string[] } | undefined;
function shippedConfig() {
  if (!shipped) {
    // Build into a copy: other tests may be packing this repository at the same time.
    const root = mkdtempSync(join(tmpdir(), "whyline-config-"));
    process.once("exit", () => rmSync(root, { recursive: true, force: true }));
    for (const file of ["package.json", "config"]) cpSync(join(KIT, file), join(root, file), { recursive: true });
    const build = spawnSync(process.execPath, [join(KIT, "node_modules/typescript/bin/tsc"), "-p", join(KIT, "config/tsconfig.build.json"),
      "--outDir", join(root, "dist/config")], { encoding: "utf8", timeout: 60_000 });
    assert.equal(build.status, 0, build.stdout + build.stderr);
    const r = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8", timeout: 60_000 });
    const [{ files }] = JSON.parse(r.stdout || assert.fail(r.stderr)) as [{ files: { path: string }[] }];
    shipped = { root, files: files.map(({ path }) => path).filter((path) => /^(package\.json$|config\/|dist\/config\/)/.test(path)) };
    assert.ok(shipped.files.length > 1, "the npm package has no config/");
  }
  return shipped;
}

/** Write a file with a string, or remove a file or folder with null. */
export type Changes = Record<string, string | null>;

export function product(t: TestContext, changes: Changes = {}): string {
  const dir = makeRepo({ ...PRODUCT, ...loaders("src/order") }, { git: false });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(KIT, "fixtures/project"), dir, { recursive: true });
  const modules = join(dir, "node_modules");
  mkdirSync(modules);
  for (const name of readdirSync(join(KIT, "node_modules"))) {
    if (name !== "@whyline") symlinkSync(join(KIT, "node_modules", name), join(modules, name));
  }
  // A copy, as in an installed kit: the rest of this repository is not there to lean on.
  const { root, files } = shippedConfig();
  for (const file of files) cpSync(join(root, file), join(modules, "@whyline/kit", file));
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

export const lint = (dir: string, ...args: string[]) => run(dir, "oxlint/bin/oxlint", [...args, "src"]);

/** `file rule` of every error the kit's lint settings report. */
export function lintErrors(dir: string): string[] {
  const { status, out, all } = lint(dir, "--format=json");
  const { diagnostics } = JSON.parse(out || assert.fail(all)) as { diagnostics: { filename: string; code: string; severity: string }[] };
  const errors = diagnostics.filter(({ severity }) => severity === "error").map(({ filename, code }) => `${filename} ${code}`);
  assert.equal(status, errors.length ? 1 : 0, all);
  return errors.sort();
}

export const typeCheck = (dir: string) => run(dir, "typescript/bin/tsc", ["-p", "."]);

export const runTest = (dir: string, file: string) => {
  // Without this, a test started from a test reports to its parent and always exits 0.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const r = spawnSync(process.execPath, ["--test", file], { cwd: dir, encoding: "utf8", timeout: 60_000, env });
  assert.ifError(r.error);
  return { status: r.status, all: `${r.stdout}\n${r.stderr}` };
};
