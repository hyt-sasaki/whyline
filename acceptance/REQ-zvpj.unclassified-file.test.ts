// REQ-zvpj: once ledger/paths.cue classifies anything, a file in HEAD that no prefix matches is a violation,
// one per top directory, or one per file at the root. Without this, a misspelled or forgotten prefix takes
// its files out of REQ-2cmn and nobody is told.
// One test on purpose: while REQ-zvpj is pending, every pending test must fail, and the "no violation"
// cases alone already pass today.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, KIT, REQ, GROUP, assertClean, check, ledger, makeRepo, violations } from "./run.ts";

const LEDGER = `paths: "ledger/": "contract"`;
const SRC = `paths: "src/": "impl"`;

function run(lines: string[], paths: string[], untracked?: string) {
  const files = Object.fromEntries(paths.map((path) => [path, "\n"]));
  const dir = makeRepo({ "ledger/ledger.cue": ledger(GOAL, REQ, GROUP), "ledger/paths.cue": ledger(...lines), ...files });
  try {
    if (untracked) writeFileSync(join(dir, untracked), "\n");
    return check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a file that no prefix matches is a violation", () => {
  const cases: [name: string, lines: string[], paths: string[], expected: string[]][] = [
    ["a misspelled directory", [LEDGER, SRC, `paths: "rulse/": "check"`], ["src/a.ts", "rules/a.rq", "rules/b/c.rq"], ["rules/"]],
    ["a misspelled root file", [LEDGER, `paths: "mise.tml": "hard"`], ["mise.toml"], ["mise.toml"]],
    ["forgotten directories and a forgotten root file", [LEDGER, SRC], ["src/a.ts", ".github/workflows/ci.yml", "設計/メモ.md", "Makefile"], [".github/", "Makefile", "設計/"]],
    ["a directory classified only in part", [LEDGER, `paths: "packages/lib/": "impl"`], ["packages/lib/a.ts", "packages/app/a.ts", "packages/web/a.ts"], ["packages/"]],
    ["a directory written without its trailing slash", [LEDGER, `paths: "src": "impl"`], ["src/a.ts"], ["src/"]],
    ["a change kind is not a classification", [LEDGER, `kinds: "src/": "product"`], ["src/a.ts"], ["src/"]],
  ];
  for (const [name, lines, paths, expected] of cases) {
    const result = run(lines, paths);
    assert.equal(result.status, 1, `${name}: ${result.stderr}`);
    const hits = violations(result).filter(({ rule }) => rule === "REQ-zvpj");
    assert.deepEqual(hits.map(({ id }) => id).sort(), expected, `${name}: ${result.lines.join("\n")}`);
    for (const { id, message, fix } of hits) {
      assert.ok(message.includes(id), message);
      assert.ok(fix.includes(id) && fix.includes("ledger/paths.cue") && !fix.includes("PR"), fix);
      for (const value of ["impl", "check", "hard", "contract", "free"]) assert.ok(fix.includes(value), `${value}: ${fix}`);
    }
  }

  // Which rows may go in together with their files is REQ-y9eb. In two steps, the top directory comes first, then its files.
  const PACKAGES = `paths: "packages/": "impl"`;
  assertClean(run([LEDGER, PACKAGES], []), "the classification alone");
  assertClean(run([LEDGER, PACKAGES], ["packages/app/a.ts"]), "then the files");
  // A nested directory with a class of its own goes the other way round: files first, then the longer prefix.
  assertClean(run([LEDGER, PACKAGES], ["packages/app/a.ts", "packages/rules/a.rq"]), "nested files first");
  assertClean(run([LEDGER, PACKAGES, `paths: "packages/rules/": "check"`], ["packages/app/a.ts", "packages/rules/a.rq"]), "then the longer prefix");

  // A file that is not committed is not checked, and neither is a repository that classifies nothing.
  assertClean(run([LEDGER], [], "note.md"), "an uncommitted file");
  assertClean(run([`kinds: "src/": "product"`], ["src/a.ts"]), "no classification");

  // The template already has the files most repositories come with.
  const dir = makeRepo(Object.fromEntries([
    "README.md", "LICENSE", ".gitignore", "AGENTS.md", "CLAUDE.md", ".github/workflows/ci.yml", ".claude/settings.json", ".codex/hooks.json",
    ".agents/skills/a/SKILL.md", "package.json", "package-lock.json", "tsconfig.json", "apm.yml", "apm.lock.yaml",
  ].map((path) => [path, "{}\n"])));
  try {
    for (const [command, ...args] of [[process.execPath, join(KIT, "src/main.ts"), "init"], ["git", "add", "-A"],
      ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "init"]]) {
      const r = spawnSync(command, args, { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
    }
    assert.deepEqual(violations(check(dir)).filter(({ rule }) => rule === "REQ-zvpj"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
