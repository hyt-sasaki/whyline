// Run from the kit root after mise run setup. Both the source copy and the two
// product repositories are disposable. The timed processes receive no environment.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const scratch = mkdtempSync(join(tmpdir(), "whyline-393-pack-"));
const kit = join(scratch, "kit");
const env = {
  HOME: scratch, PATH: [dirname(process.execPath), "/usr/local/bin", "/usr/bin", "/bin"].join(":"),
  npm_config_cache: process.env.npm_config_cache, npm_config_offline: "true",
};
const run = (cwd: string, command: string, ...args: string[]) =>
  execFileSync(command, args, { cwd, env, encoding: "utf8", timeout: 60_000 }).trim();

const domain = "src/order/domain";
const entry = 'export { orderFlow } from "./workflow.ts";\n';
const spec = 'const order: { initial: string } = { initial: "draft" };\n';
const standalone = spec + "export const orderFlow = order;\n";
const valueImport = 'import { defineWorkflow } from "@whyline/kit/domain";\n' +
  spec + "export const orderFlow = defineWorkflow(order);\n";
const reader = 'import { orderFlow } from "./src/order/domain/index.ts";\n' +
  'console.log(orderFlow.initial, orderFlow[Symbol.for("393")] === true);\n';

function product(name: string, source: string) {
  const dir = join(scratch, name);
  mkdirSync(join(dir, domain), { recursive: true });
  run(dir, "git", "init", "-q", "-b", "main");
  assert.equal(run(dir, "git", "rev-parse", "--show-toplevel"), dir);
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}\n');
  const tarball = run(kit, "npm", "pack", "--silent", "--pack-destination", dir);
  console.log(name, "npm pack ->", tarball);
  run(dir, "npm", "install", "--offline", "--no-save", "--no-package-lock",
    "--no-audit", "--no-fund", "--ignore-scripts", "./" + tarball);
  const installed = JSON.parse(readFileSync(join(dir, "node_modules/@whyline/kit/package.json"), "utf8"));
  console.log(name, "installed", installed.name + "@" + installed.version, "exports", installed.exports ?? null);
  assert.equal(installed.name, "@whyline/kit");
  writeFileSync(join(dir, domain, "index.ts"), entry);
  writeFileSync(join(dir, domain, "workflow.ts"), source);
  writeFileSync(join(dir, "read.mjs"), reader);
  return dir;
}

function read(dir: string) {
  const args = ["--permission", "--allow-fs-read=" + dir, "read.mjs"];
  const start = process.hrtime.bigint();
  const result = spawnSync(process.execPath, args, { cwd: dir, env: {}, encoding: "utf8", timeout: 10_000 });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  if (result.error) throw result.error;
  return { ...result, ms };
}

function negative(dir: string, label: string, error: string) {
  const result = read(dir);
  console.log(label, "exit", result.status, result.stderr.match(/ERR_[A-Z_]+/)?.[0]);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(error), result.stderr);
}

try {
  console.log("Node", process.version, "npm", run(root, "npm", "-v"), "kit", run(root, "git", "rev-parse", "HEAD"));
  mkdirSync(kit);
  const archive = execFileSync("git", ["archive", "HEAD", "--", "src", "package.json", "tsconfig.json",
    "config", "rules", "ledger/schema.cue", "README.md", "LICENSE"], { cwd: root, env, maxBuffer: 32 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-"], { cwd: kit, input: archive, env });
  symlinkSync(join(root, "node_modules"), join(kit, "node_modules"), "dir");
  const plain = product("plain", standalone);

  // This change exists only in the scratch copy. Keep the normal prepack build.
  const manifest = join(kit, "package.json");
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  assert.equal(pkg.exports, undefined);
  pkg.exports = { "./domain": "./dist/domain.js" };
  writeFileSync(manifest, JSON.stringify(pkg));
  writeFileSync(join(kit, "dist/domain.js"), 'export function defineWorkflow(value) {\n' +
    '  return Object.defineProperty(value, Symbol.for("393"), {value:true});\n}\n');
  const withValue = product("value", valueImport);
  const cases = [
    { name: "plain", dir: plain, output: "draft false", times: [] as number[] },
    { name: "value", dir: withValue, output: "draft true", times: [] as number[] },
  ];
  // Swap the order each round. Keep the first run, including any cold start.
  for (let i = 0; i < 10; i++) {
    for (const sample of i % 2 === 0 ? cases : cases.toReversed()) {
      const result = read(sample.dir);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), sample.output);
      sample.times.push(result.ms);
    }
  }
  for (const { name, output, times } of cases) {
    const sorted = times.toSorted((a, b) => a - b);
    console.log(name, "10/10 exit 0 ->", output);
    console.log("ms", times.map(ms => ms.toFixed(6)).join(" "));
    console.log("median ms", ((sorted[4] + sorted[5]) / 2).toFixed(3));
  }

  writeFileSync(join(plain, domain, "workflow.ts"), valueImport);
  negative(plain, "unmodified kit + value import", "ERR_MODULE_NOT_FOUND");
  writeFileSync(join(plain, domain, "workflow.ts"), 'enum State { Draft }\nexport const orderFlow = State.Draft;\n');
  negative(plain, "enum", "ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX");
  writeFileSync(join(plain, domain, "workflow.ts"), standalone);
  writeFileSync(join(plain, domain, "index.ts"), entry.replace("workflow.ts", "workflow"));
  negative(plain, "missing extension", "ERR_MODULE_NOT_FOUND");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
