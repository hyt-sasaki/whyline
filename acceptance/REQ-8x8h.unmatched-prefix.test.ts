// REQ-8x8h: a prefix in ledger/paths.cue whose top directory exists in HEAD but which matches no file in HEAD
// is a violation, one per prefix. A misspelled nested prefix would otherwise fall back to a shorter one.
// One test on purpose: while REQ-8x8h is pending, every pending test must fail, and the "no violation"
// cases alone already pass today.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, REQ, GROUP, assertClean, check, ledger, makeRepo, violations } from "./run.ts";

const FILES = {
  "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
  "package.json": "{}\n",
  "src/kernel/graph.ts": "\n",
};

// Classify the other files, so that only the prefixes under test can be violations.
const OTHERS = [`paths: "ledger/": "contract"`, `paths: "package.json": "hard"`];

function run(lines: string[], untracked?: string) {
  const dir = makeRepo({ ...FILES, "ledger/paths.cue": ledger(...OTHERS, ...lines) });
  try {
    if (untracked) writeFileSync(join(dir, untracked), "\n");
    return check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a prefix under an existing top directory that matches no file is a violation", () => {
  const bad = run([
    `paths: "src/": "impl"`,
    `paths: "src/kernal/": "check"`, // misspelled directory
    `paths: "src/kernel": "check"`, // a directory without its trailing slash names a file
    `kinds: "src/kernel/graf.ts": "product"`, // misspelled file
  ]);
  assert.equal(bad.status, 1, bad.stderr);
  const hits = violations(bad).filter((violation) => violation.rule === "REQ-8x8h");
  assert.equal(hits.length, 3, bad.lines.join("\n"));
  for (const prefix of ["src/kernal/", "src/kernel", "src/kernel/graf.ts"]) {
    assert.equal(hits.filter(({ message }) => message.split(/[\s"'「」（）、]+/).includes(prefix)).length, 1, prefix);
  }

  // A file that is not committed does not count as a match.
  const uncommitted = run([`paths: "src/": "impl"`, `paths: "src/new.ts": "impl"`], "src/new.ts");
  assert.deepEqual(violations(uncommitted).map(({ rule }) => rule), ["REQ-8x8h"], uncommitted.lines.join("\n"));

  // Prefixes that match, a top directory that does not exist yet, and a file at the root pass.
  assertClean(run([
    `paths: "src/": "impl"`,
    `paths: "src/kernel/": "check"`,
    `paths: "mise.toml": "hard"`,
    `paths: "acceptance/": "contract"`,
    `paths: "docs/spec/": "free"`,
    `kinds: "src/": "product"`,
    `kinds: "ledger/": "spec"`,
  ]), "valid prefixes");
});
