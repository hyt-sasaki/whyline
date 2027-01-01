// Write one commit in a throwaway repository.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Files to write in one commit (null deletes the file, a commit is what a submodule points to). */
export type Edits = Record<string, string | Uint8Array | { commit: string } | null>;

export function git(cwd: string, ...args: string[]): void {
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
