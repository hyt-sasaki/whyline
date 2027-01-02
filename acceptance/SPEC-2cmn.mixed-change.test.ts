// SPEC-2cmn: one diff (from the base to HEAD) that touches both a check-side path and an
// implementation-side path is a violation. The check side is check, hard and contract in
// ledger/paths.cue, plus files called from mise tasks or package.json scripts and files that
// acceptance tests import or read. A file classified as impl stays on the implementation side even
// when a task or a test uses it. When several prefixes match, the longest one wins.
// Files called from hook settings are REQ-2vgv.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { commit } from "../test-support/commit.ts";
import { whyline } from "./route.ts";
import { GOAL, REQ, GROUP, assertClean, check, ledger, makeRepo, pendingMarker, violations } from "../test-support/run.ts";

const PATHS = ledger(
  `paths: "rules/": "check"`,
  `paths: "acceptance/": "check"`,
  `paths: "src/contract/": "contract"`,
  `paths: "ledger/pending/": "contract"`,
  `paths: "src/": "impl"`,
  // A free file still counts as check side when a task or a test uses it.
  ...["docs/", "ledger/", "data/", "support/", "tools/", "scripts/", "mise.toml", "package.json", "README.md"].map((path) => `paths: "${path}": "free"`),
);
const BASE = {
  "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
  "ledger/paths.cue": PATHS,
  "ledger/pending/REQ-0001.cue": pendingMarker("REQ-0001"),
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

test("検査側と実装側の両方を変えた差分は、違反になる", () => {
  const dir = makeRepo(BASE);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  // A marker must keep naming the REQ in its file name.
  const contents = (path: string) => path.startsWith("ledger/pending/") ? pendingMarker(basename(path, ".cue")) : "";
  function changed(paths: string[]) {
    // Start every diff at the same commit, including after the example that adds README.md.
    git("switch", "-qC", "work", "origin/main");
    for (const path of paths) writeFileSync(join(dir, path), contents(path) + "// changed\n");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "change");
    assert.deepEqual(git("diff", "--name-only", "origin/main", "HEAD").trim().split("\n").sort(), paths.toSorted());
    return check(dir);
  }

  // The message names only the first path on each side. Keep each pair visible, including
  // implementation files that a test imports or a script runs. An implementation change may only
  // remove a pending marker (REQ-8nye), so adding or editing one counts as the check side.
  const editedMarker = "ledger/pending/REQ-0001.cue"; // BASE already has it.
  const addedMarker = "ledger/pending/REQ-0002.cue";
  const checkSide = ["rules/x.rq", "src/contract/api.ts", "tools/lint.ts", "scripts/fmt.ts", "support/helper.ts", "data/expected.json"];
  const pairs = [...checkSide.map((path) => [path, "src/a.ts"]), [addedMarker, "src/used.ts"], [editedMarker, "src/start.ts"]];
  for (const paths of pairs) {
    const run = changed(paths);
    const label = [paths.join(" + "), run.stderr, ...run.lines].join("\n");
    assert.equal(run.status, 1, label);
    const hits = violations(run).filter(({ rule, verdict }) => rule === "SPEC-2cmn" && verdict === "violation");
    assert.equal(hits.length, 1, label);
    for (const path of paths) assert.ok(hits[0].message.includes(path), label);
  }

  assertClean(changed(["src/a.ts"]), "src/a.ts alone");
  // Each group stays on one side. If a combined check fails, identify the original
  // example, and still fail if only the combination triggers the error.
  for (const examples of [
    [["src/used.ts", "src/start.ts", "src/a.ts"], ["src/a.ts", "docs/note.md"]],
    [["rules/x.rq", "acceptance/REQ-0001.flow.test.ts"], ["rules/x.rq", "README.md"]],
  ]) {
    const paths = [...new Set(examples.flat())];
    const run = changed(paths);
    try {
      assertClean(run, paths.join(" + "));
    } catch (error) {
      for (const example of examples) assertClean(changed(example), example.join(" + "));
      throw error;
    }
  }
});

test("mise のタスクから呼ばれるファイルは、コマンドの書き方が違っても、すべて検査側に数える", async () => {
  // コマンドごとに別のファイルを呼ぶ。1 つのファイルを使い回すと、読み落とした書き方がほかの書き方に隠れる。
  const called = {
    "tools/plain.ts": "node tools/plain.ts",
    "tools/env-value.ts": "FOO=1 node tools/env-value.ts",
    "tools/env.ts": "env X=1 node tools/env.ts",
    "tools/mise-exec.ts": "mise exec -- node tools/mise-exec.ts",
    "tools/timeout.ts": "timeout 5 node tools/timeout.ts",
    "tools/subshell.ts": "(node tools/subshell.ts)",
    "tools/if.ts": "if true; then node tools/if.ts; fi",
    "tools/substitution.ts": "$(node tools/substitution.ts)",
    "tools/npx.ts": "npx tsx tools/npx.ts",
    "tools/after-import.ts": "node --import ./tools/imported.mjs tools/after-import.ts",
    "tools/shell-string.ts": "bash -c 'node tools/shell-string.ts'",
  };
  const notCalled = {
    "tools/argument.ts": "node tools/plain.ts tools/argument.ts",
    "tools/comment.ts": "node tools/plain.ts # node tools/comment.ts",
  };
  const checkSide = [...Object.keys(called), "tools/imported.mjs"];
  const files = [...checkSide, ...Object.keys(notCalled)];
  const write = (text: string) => Object.fromEntries(files.map((path) => [path, text]));

  const dir = makeRepo({
    ...BASE,
    // 検査側に数えなければ「ずれだけ見る」になるので、区分の理由には出ない。
    "ledger/reads.cue": ledger(`reads: "tools/": "drift"`),
    ...write("// before\n"),
    "mise.toml": `[tasks.lint]\nrun = ${JSON.stringify([...Object.values(called), ...Object.values(notCalled)])}\n`,
  });
  commit(dir, write("// after\n"));

  // whyline check は検査側のパスを 1 つだけ示すので、検査側に数えたパスは whyline route の理由で確かめる。
  const run = await whyline(dir, "route");
  assert.equal(run.status, 0, run.stderr);
  const { reasons } = JSON.parse(run.lines[0]) as { reasons: string[] };
  assert.deepEqual(files.filter((path) => reasons.some((reason) => reason.startsWith(path + " "))).sort(), checkSide.toSorted());
});
