// Helpers for the acceptance tests and the tests under dev/: build a throwaway product repository and run `whyline check` in it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { TestContext } from "node:test";

// The user's git settings must not change a result. Signing every throwaway commit also takes about 0.1 s each.
process.env.GIT_CONFIG_GLOBAL = devNull;
process.env.GIT_CONFIG_NOSYSTEM = "1";

export const KIT = join(import.meta.dirname, "..");

export const GOAL = `nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}`;
// verify is "manual": with "test" and no acceptance test, REQ-0001 would be a REQ-f8py violation.
export const REQ = req("REQ-0001", 'verify: "manual"');
export const GROUP = `nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0001"]}`;

/** A ledger file in the product repository. The schema comes from the kit. */
export const ledger = (...lines: string[]) => ["package ledger", "", ...lines, ""].join("\n");

const made: string[] = [];
// Every test file is a process of its own, so this runs after its last test. A test cannot forget to clean up.
process.on("exit", () => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

/** A temp directory that goes away with the test process. The path is real, because macOS links its temp folder. */
export function tempDir(name: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `whyline-${name}-`)));
  made.push(dir);
  return dir;
}

/**
 * Make a product repository in a temp directory.
 * With git, it has one commit on main, and origin/main points to the same commit,
 * so either can serve as the base.
 */
export function makeRepo(files: Record<string, string>, opts: { git?: boolean } = {}): string {
  const dir = tempDir("acc");
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  if (opts.git ?? true) {
    const git = (...args: string[]) => {
      const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
      if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    };
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "init");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
  }
  return dir;
}

/** The kit's working tree as a repository of its own, committed on main, with extra ledger lines. */
export function kitCopy(t?: TestContext, ...lines: string[]): string {
  const files = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: KIT, encoding: "utf8" }).stdout;
  const dir = makeRepo({ "ledger/fixture.cue": ledger(...lines) });
  t?.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of files.split("\0")) {
    if (path && existsSync(join(KIT, path))) cpSync(join(KIT, path), join(dir, path), { recursive: true, verbatimSymlinks: true });
  }
  for (const args of [["add", "-A"], ["commit", "-qm", "kit"], ["update-ref", "refs/remotes/origin/main", "HEAD"]]) {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  // Copied, not linked: Node's permissions allow reading this repository only.
  cpSync(join(KIT, "node_modules"), join(dir, "node_modules"), { recursive: true, verbatimSymlinks: true });
  return dir;
}

/** A copy of what the CLI itself needs, without rules or package.json: a test adds the ones it changes. */
export function cliCopy(): string {
  const kit = realpathSync(tempDir("kit"));
  for (const path of ["src", "ledger/schema.cue", "node_modules/oxigraph", "node_modules/unbash"]) {
    cpSync(join(KIT, path), join(kit, path), { recursive: true });
  }
  return kit;
}

export function which(name: string): string | undefined {
  for (const d of (process.env.PATH ?? "").split(delimiter)) {
    if (d && existsSync(join(d, name))) return join(d, name);
  }
  return undefined;
}

/**
 * The environment for mise in a repository made by `whyline init`, as a person has it after trusting its mise.toml once.
 * mise.toml may call whyline from node_modules/.bin or from PATH (#633). Both are the repository's own copy, never a download.
 * whyline's own CI sets CHECK_BASE for its own diff, and a throwaway repository must not read that.
 */
export function miseEnv(cwd: string): NodeJS.ProcessEnv {
  const { CHECK_BASE: _, ...env } = process.env;
  return {
    ...env,
    PATH: [join(cwd, "node_modules/.bin"), env.PATH].join(delimiter),
    MISE_DISABLE_TOOLS: "github:hyt-sasaki/whyline",
    MISE_TRUSTED_CONFIG_PATHS: [cwd, env.MISE_TRUSTED_CONFIG_PATHS].filter(Boolean).join(delimiter),
  };
}

export function mise(cwd: string, ...args: string[]): { status: number | null; stdout: string; stderr: string; out: string } {
  assert.ok(which("mise"), "mise is not on PATH");
  const { status, stdout, stderr } = spawnSync("mise", args, { cwd, encoding: "utf8", timeout: 120_000, env: miseEnv(cwd) });
  return { status, stdout, stderr, out: `${stdout}\n${stderr}` };
}

/** A PATH that has git but no cue. */
export function pathWithoutCue(...alsoLink: string[]): string {
  const bin = tempDir("bin");
  for (const name of ["git", ...alsoLink]) {
    const path = which(name);
    if (path) symlinkSync(path, join(bin, name));
  }
  return bin;
}

/** A PATH whose cue runs `vet` for real and fails every other subcommand (such as export). */
export function pathWithBrokenExport(): string {
  const cue = which("cue");
  if (!cue) throw new Error("cue is not on PATH");
  const bin = tempDir("bin");
  const fake = join(bin, "cue");
  writeFileSync(
    fake,
    `#!/bin/sh\nif [ "$1" = "vet" ]; then exec "${cue}" "$@"; fi\necho "export failed (test)" >&2\nexit 1\n`,
  );
  chmodSync(fake, 0o755);
  return `${bin}${delimiter}${process.env.PATH ?? ""}`;
}

/** A PATH whose cue fails `vet` the way an internal error does (exit 3), and runs every other subcommand for real. */
export function pathWithCrashingVet(): string {
  const cue = which("cue");
  if (!cue) throw new Error("cue is not on PATH");
  const bin = tempDir("bin");
  const fake = join(bin, "cue");
  writeFileSync(
    fake,
    `#!/bin/sh\nif [ "$1" = "vet" ]; then echo "internal error (test)" >&2; exit 3; fi\nexec "${cue}" "$@"\n`,
  );
  chmodSync(fake, 0o755);
  return `${bin}${delimiter}${process.env.PATH ?? ""}`;
}

export type Run = { status: number | null; lines: string[]; stderr: string };

/** A clean check exits 0 and prints only the summary. A pending finding still has its own line. */
export function assertClean(run: Run, context = "whyline check"): void {
  const output = [`${context} (exit ${run.status})`, run.stderr, ...run.lines].filter(Boolean).join("\n");
  assert.equal(run.status, 0, output);
  assert.equal(run.lines.length, 1, `expected only the summary:\n${output}`);
  assert.equal((JSON.parse(run.lines[0]) as { violations: number }).violations, 0, output);
}

/** Run `whyline <args>` with the repository as the working directory. */
export function cli(cwd: string, args: string[], { input, env, kit = KIT }: { input?: string; env?: { PATH?: string; NODE_NO_WARNINGS?: string }; kit?: string } = {}): Run {
  const r = spawnSync(process.execPath, [join(kit, "src/main.ts"), ...args], {
    cwd,
    env: { ...process.env, ...env },
    input,
    encoding: "utf8",
    timeout: 120_000,
  });
  const lines = r.stdout.split("\n").filter((l) => l.trim() !== "");
  return { status: r.status, lines, stderr: r.stderr };
}

export const check = (cwd: string, env: { PATH?: string } = {}, kit = KIT): Run => cli(cwd, ["check"], { env, kit });

/** Run `whyline test` (the acceptance tests of the product repository, aware of the pending markers). */
export const runTests = (cwd: string, kit = KIT): Run => cli(cwd, ["test"], { kit });

/** A REQ that needs an acceptance test, and a test that fails. */
export const TESTED = req("REQ-0003", 'verify: "test"');
export const failing = `import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("fails", () => { assert.equal(1, 2); });\n`;

/** The pending marker for one REQ, as a file of its own under ledger/pending/. */
export const pendingMarker = (req: string) => ledger(`pending: "${req}": true`);

/** apm.lock.yaml。APM 0.39 が書く記録のうち、パッケージを見分ける項目とバージョン。キーは「所有者/名前」。 */
export const apmLock = (packages: Record<string, string>) => `lockfile_version: '4'\ndependencies:\n${
  Object.entries(packages).map(([repo, version]) => `- repo_url: ${repo}\n  name: ${repo.split("/")[1]}\n  host: github.com\n  resolved_ref: v${version}\n  version: ${version}\n`).join("")
}`;

export type Violation = { rule: string; verdict: string; id: string; message: string; fix: string };

/** A requirement of GOAL-0001 and its decision. */
export function req(id: string, fields: string): string {
  return `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: "s", ${fields}}\n${decides(id)}`;
}

/** A specification of GOAL-0001 and its decision. */
export const spec = (id: string, fields = "", statement = "s") =>
  `nodes: "${id}": {kind: "Spec", goal: "GOAL-0001", statement: "${statement}", verify: "test"${fields && ", " + fields}}\n${decides(id)}`;

/** One decision for each requirement or specification: without one, it would be a REQ-cq9n violation. */
export function decides(...ids: string[]): string {
  return ids.map((id) => {
    const decision = `DEC-${id[0].toLowerCase()}${id.slice(-3)}`;
    return `nodes: "${decision}": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["${id}"]}`;
  }).join("\n");
}

/** Every line but the last is a violation; the last line is the summary. */
export function violations(run: Run): Violation[] {
  return run.lines.slice(0, -1).map((l) => JSON.parse(l) as Violation);
}

/** The IDs that one rule reports when `whyline check` runs on its own example, fixtures/<rule>/<name>.cue. */
export function reported(rule: string, name: string): string[] {
  const example = readFileSync(join(KIT, "fixtures", rule, `${name}.cue`), "utf8");
  const run = check(makeRepo({ "ledger/ledger.cue": example }));
  // No rule runs on a ledger with a broken shape, so "nothing reported" would mean nothing.
  assert.ok((JSON.parse(run.lines.at(-1) ?? "{}") as { rules: number }).rules > 0, [run.stderr, ...run.lines].join("\n"));
  return violations(run).filter((v) => v.rule === rule).map((v) => v.id).sort();
}
