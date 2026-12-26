// REQ-4h3p: `whyline init area <name>` lays out src/<name>/{domain,app,adapters} and the public entry src/<name>/index.ts.
// One test on purpose: while REQ-4h3p is pending, every pending test must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { KIT, makeRepo } from "./run.ts";

test("whyline init area lays out a module that survives a commit", (t) => {
  const repo = makeRepo({ "README.md": "# product\n", "src/order/index.ts": "export const order = 1;\n" });
  const clone = `${repo}-clone`;
  t.after(() => { for (const dir of [repo, clone]) rmSync(dir, { recursive: true, force: true }); });
  const run = (command: string, ...args: string[]) => {
    const r = spawnSync(command, args, { cwd: repo, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, `${args.join(" ")}\n${r.stderr}`);
    return r.stdout;
  };

  for (const name of ["billing", "請求"]) {
    run(process.execPath, join(KIT, "src/main.ts"), "init", "area", name);
    assert.ok(existsSync(join(repo, `src/${name}/index.ts`)), `src/${name}/index.ts should be there`);
  }
  // Another module and the rest of the repository stay as they were.
  assert.equal(run("git", "status", "--porcelain", "--untracked-files=no"), "");
  const added = run("git", "-c", "core.quotePath=false", "ls-files", "--others").trim().split("\n");
  assert.deepEqual(added.filter((path) => !/^src\/(billing|請求)\//.test(path)), []);

  // The layer rules apply only to a module that has domain/ (DEC-7tgm). Git does not keep an empty directory,
  // so a fresh clone would turn those rules off without a word.
  run("git", "add", "-A");
  run("git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "add modules");
  run("git", "clone", "-q", repo, clone);
  for (const name of ["billing", "請求"]) {
    for (const layer of ["domain", "app", "adapters"]) {
      const path = `src/${name}/${layer}`;
      assert.ok(statSync(join(clone, path), { throwIfNoEntry: false })?.isDirectory(), `${path} should be a directory in a fresh clone`);
    }
  }
});
