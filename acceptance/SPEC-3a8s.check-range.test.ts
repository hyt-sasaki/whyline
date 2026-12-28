// SPEC-3a8s: a check that looks only at commits says which commits, so "0 violations" is not read as "everything was checked".
// One test on purpose: while SPEC-3a8s is pending, every pending test must fail.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { commit, whyline } from "./route.ts";
import { GOAL, REQ, GROUP, ledger, makeRepo, violations } from "./run.ts";

const PATHS = ledger(`paths: "ledger/": "contract"`, `paths: "config/": "check"`, `paths: "src/": "impl"`);

test("変更の検査が見たコミットの範囲と、コミットしていない変更が入っていないことを標準エラーに出す", async (t) => {
  const dir = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP), "ledger/paths.cue": PATHS, "config/x.json": "{}\n", "src/a.ts": "\n",
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  const head = () => git("rev-parse", "HEAD");
  const base = head();
  const checked = async (status: number, label: string) => {
    const run = await whyline(dir, "check");
    assert.equal(run.status, status, `${label}\n${run.stderr}`);
    // The base and HEAD, in this order, on one line that also says what is left out.
    const line = run.stderr.split("\n").find((text) => text.includes("コミットしていない変更"));
    assert.ok(line, `${label}\n${run.stderr}`);
    assert.deepEqual(line.match(/\b[0-9a-f]{40}\b/g), [base, head()], `${label}\n${line}`);
    return run;
  };

  await checked(0, "nothing changed since the base");
  commit(dir, { "src/a.ts": "export {};\n" });
  // main moves on after the branch was cut: the range still starts where the branch left main, not at the tip of main.
  git("update-ref", "refs/remotes/origin/main",
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit-tree", "-p", base, "-m", "main moved", `${base}^{tree}`));
  const before = await checked(0, "one committed change");

  writeFileSync(join(dir, "config/x.json"), "{ }\n");
  const uncommitted = await checked(0, "the check side changed, not committed");
  assert.deepEqual([uncommitted.lines, uncommitted.stderr], [before.lines, before.stderr]);

  commit(dir, {});
  const after = await checked(1, "the same change, committed"); // 対：コミットすると違反になる
  assert.ok(violations(after).some(({ id }) => id === "config/x.json"), after.lines.join("\n"));

  // No range was looked at when the ledger could not be read, so nothing says one was.
  writeFileSync(join(dir, "ledger/ledger.cue"), "package ledger\n\nnodes: {\n");
  const unread = await whyline(dir, "check");
  assert.notEqual(unread.status, 0, unread.stderr);
  assert.doesNotMatch(unread.stderr, /コミットしていない変更/);
});
