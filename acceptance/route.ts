// Helpers for the `whyline route` acceptance tests: a small product repository, one change on top of its
// base commit (origin/main), and a runner.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GOAL, KIT, REQ, SPEC, ledger, makeRepo, pendingMarker, type Run } from "./run.ts";

export const lines = (count: number) => "a\n".repeat(count);
export const paths = (rules: string) => ledger(
  `paths: "rules/": "${rules}"`,
  `paths: "mise.toml": "hard"`,
  `paths: "ledger/": "contract"`,
  `paths: "acceptance/": "contract"`,
  `paths: "src/": "impl"`,
  `paths: "docs/": "free"`,
);
const BASE = {
  "ledger/ledger.cue": ledger(GOAL, REQ, SPEC),
  "ledger/paths.cue": paths("check"),
  "ledger/pending/REQ-0001.cue": pendingMarker("REQ-0001"),
  "acceptance/REQ-0001.flow.test.ts":
    `import { readFileSync } from "node:fs";\nimport "../src/used.ts";\nreadFileSync("docs/expected.json", "utf8");\n`,
  "rules/x.rq": lines(1000),
  "mise.toml": "\n",
  "README.md": "\n",
  "docs/expected.json": "{}\n",
  "docs/note.md": "\n",
  "src/a.ts": "\n",
  "src/used.ts": "\n",
  "src/b.ts": lines(1000),
  "src/c.ts": lines(5000),
};

/** Files to write in one commit (null deletes the file). */
export type Edits = Record<string, string | Uint8Array | null>;

/** Commit each set of edits in order on top of the base, then run `whyline route`. */
export async function route(commits: Edits | Edits[], ...args: string[]): Promise<Run> {
  const dir = makeRepo(BASE);
  try {
    for (const edits of [commits].flat()) {
      for (const [path, body] of Object.entries(edits)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        if (body === null) rmSync(join(dir, path));
        else writeFileSync(join(dir, path), body);
      }
      for (const git of [["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "change"]]) {
        const r = spawnSync("git", git, { cwd: dir, encoding: "utf8" });
        assert.equal(r.status, 0, r.stderr);
      }
    }
    return await new Promise((resolve) => {
      execFile(process.execPath, [join(KIT, "src/main.ts"), "route", ...args], {
        cwd: dir, encoding: "utf8", timeout: 60_000,
      }, (error, stdout, stderr) => resolve({
        status: error ? (typeof error.code === "number" ? error.code : null) : 0,
        lines: stdout.split("\n").filter((l) => l.trim() !== ""), stderr,
      }));
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
