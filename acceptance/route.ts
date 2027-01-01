// Helpers for the `whyline route` acceptance tests: a small product repository, one change on top of its
// base commit (origin/main), and a runner.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GOAL, KIT, REQ, GROUP, ledger, makeRepo, pendingMarker, type Run } from "./run.ts";

export const lines = (count: number) => "a\n".repeat(count);
export const paths = (rules: string) => ledger(
  `paths: "rules/": "${rules}"`,
  `paths: "mise.toml": "hard"`,
  `paths: "ledger/": "contract"`,
  `paths: "acceptance/": "contract"`,
  `paths: "src/": "impl"`,
  `paths: "docs/": "free"`,
  `reads: {"ledger/": "summary", "src/": "drift", "src/auth/": "diff", "docs/": "drift"}`,
);
/** 人が差分を読む区分。read-all は、#640 の 3 本目で whyline route が出さなくなる古い名前で、4 本目で消す。 */
export const READ_DIFF = /^(?:diff|read-all)$/;
const BASE = {
  "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
  "ledger/paths.cue": paths("check"),
  "ledger/auth.cue": ledger(`paths: "src/auth/": "check"`),
  "ledger/pending/REQ-0001.cue": pendingMarker("REQ-0001"),
  "acceptance/REQ-0001.flow.test.ts":
    `import { readFileSync } from "node:fs";\nimport "../src/used.ts";\nreadFileSync("docs/expected.json", "utf8");\n`,
  "rules/x.rq": lines(1000),
  "mise.toml": "\n",
  "README.md": "\n",
  "docs/expected.json": "{}\n",
  "docs/note.md": "\n",
  "src/a.ts": "\n",
  "src/auth/x.ts": "\n",
  "src/used.ts": "\n",
  "src/b.ts": lines(1000),
  "src/c.ts": lines(5000),
  "src/d.ts": "a".repeat(100_000) + "\n",
};

/** Files to write in one commit (null deletes the file, a commit is what a submodule points to). */
export type Edits = Record<string, string | Uint8Array | { commit: string } | null>;

function git(cwd: string, ...args: string[]): void {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
}

export function commit(dir: string, edits: Edits): void {
  for (const [path, body] of Object.entries(edits)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    if (body === null) rmSync(join(dir, path));
    else if (typeof body === "object" && "commit" in body) {
      mkdirSync(join(dir, path)); // Without the directory, `git add -A` would remove the entry again.
      git(dir, "update-index", "--add", "--cacheinfo", `160000,${body.commit},${path}`);
    } else writeFileSync(join(dir, path), body);
  }
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "change");
}

/** Run a whyline command without blocking, so a test can run many repositories at once. */
export function whyline(cwd: string, ...args: string[]): Promise<Run> {
  return new Promise((resolve) => {
    execFile(process.execPath, [join(KIT, "src/main.ts"), ...args], { cwd, encoding: "utf8", timeout: 60_000 },
      (error, stdout, stderr) => resolve({
        status: error ? (typeof error.code === "number" ? error.code : null) : 0,
        lines: stdout.split("\n").filter((l) => l.trim() !== ""), stderr,
      }));
  });
}

/** Commit each set of edits in order on top of the base, then run `whyline route`. */
export function route(commits: Edits | Edits[], ...args: string[]): Promise<Run> {
  return run([commits].flat(), args);
}

/** The same with one commit, after origin/main has moved ahead by another one. */
export function routeBehind(main: Edits, edits: Edits): Promise<Run> {
  return run([edits], [], main);
}

async function run(commits: Edits[], args: string[], main?: Edits): Promise<Run> {
  const dir = makeRepo(BASE);
  try {
    if (main) {
      git(dir, "checkout", "-q", "-b", "ahead");
      commit(dir, main);
      git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
      git(dir, "checkout", "-q", "-");
    }
    for (const edits of commits) commit(dir, edits);
    return await whyline(dir, "route", ...args);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
