// REQ-2cmn: one diff (from the base to HEAD) that touches both a check-side path and an
// implementation-side path is a violation. The check side is check, hard and contract in
// ledger/paths.cue, plus files called from mise tasks or package.json scripts and files that
// acceptance tests import or read. A file classified as impl stays on the implementation side even
// when a task or a test uses it. When several prefixes match, the longest one wins.
// Files called from hook settings are REQ-2vgv.
// One test on purpose: while REQ-2cmn is pending, every pending test must fail, and the
// "no violation" cases alone already pass today.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { GOAL, REQ, GROUP, assertClean, check, ledger, makeRepo, violations, type Run } from "./run.ts";

const PATHS = ledger(
  `paths: "rules/": "check"`,
  `paths: "acceptance/": "check"`,
  `paths: "src/contract/": "contract"`,
  `paths: "src/": "impl"`,
  // A free file still counts as check side when a task or a test uses it.
  ...["docs/", "ledger/", "data/", "support/", "tools/", "scripts/", "mise.toml", "package.json", "README.md"].map((path) => `paths: "${path}": "free"`),
);
const BASE = {
  "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
  "ledger/paths.cue": PATHS,
  "mise.toml": `[tasks.lint]\nrun = "node tools/lint.ts"\n`,
  "package.json": `{"type":"module","scripts":{"fmt":"node scripts/fmt.ts","start":"node src/start.ts"}}\n`,
  "acceptance/REQ-0001.flow.test.ts":
    `import { readFileSync } from "node:fs";\nimport { helper } from "../support/helper.ts";\nimport { used } from "../src/used.ts";\nhelper(used);\nreadFileSync("data/expected.json", "utf8");\n`,
  "data/expected.json": "{}\n",
  "support/helper.ts": "export function helper() {}\n",
  "tools/lint.ts": "\n",
  "scripts/fmt.ts": "\n",
  "rules/x.rq": "\n",
  "src/a.ts": "\n",
  "src/start.ts": "\n",
  "src/used.ts": "export const used = 1;\n",
  "src/contract/api.ts": "\n",
  "docs/note.md": "\n",
};

/** Commit edits to the given files on top of the base commit (origin/main), then run whyline check. */
function changed(paths: string[]): Run {
  const dir = makeRepo(BASE);
  try {
    for (const path of paths) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), "// changed\n");
    }
    for (const args of [["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "change"]]) {
      const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
    }
    return check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const mixed = (run: Run) => violations(run).filter((v) => v.rule === "REQ-2cmn");

test("a diff that touches both the check side and the implementation side is a violation", () => {
  // Mixed diffs: a rule, a contract path (longer than src/), a file a mise task or a
  // package.json script runs, a file an acceptance test imports, and a file it reads, each with src/a.ts.
  for (const checkSide of ["rules/x.rq", "src/contract/api.ts", "tools/lint.ts", "scripts/fmt.ts", "support/helper.ts", "data/expected.json"]) {
    const run = changed([checkSide, "src/a.ts"]);
    assert.equal(run.status, 1, `${checkSide}: ${run.stderr}\n${run.lines.join("\n")}`);
    const hits = mixed(run);
    assert.equal(hits.length, 1, `${checkSide}: ${run.lines.join("\n")}`);
    assert.ok(hits[0].message.includes(checkSide) && hits[0].message.includes("src/a.ts"), hits[0].message);
  }

  // Implementation files that a test imports or a script runs still count as implementation, on either side of the mix.
  assertClean(changed(["src/used.ts", "src/start.ts", "src/a.ts"]), "implementation files only");
  assert.equal(mixed(changed(["rules/x.rq", "src/used.ts"])).length, 1);
  assert.equal(mixed(changed(["rules/x.rq", "src/start.ts"])).length, 1);

  // One side only, or free paths next to one side, passes the check (exit 0).
  for (const paths of [["src/a.ts"], ["rules/x.rq", "acceptance/REQ-0001.flow.test.ts"], ["src/a.ts", "docs/note.md"], ["rules/x.rq", "README.md"]]) {
    assertClean(changed(paths), paths.join(", "));
  }
});
