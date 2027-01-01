import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("比較元だけに入ったルールを実装の差分には数えない", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "whyline-change-base-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const put = (file: string, value: string) => writeFileSync(join(repo, file), value);
  git("init", "-b", "main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.test");
  for (const path of ["rules", "src", "ledger"]) mkdirSync(join(repo, path));
  put("ledger/paths.cue", 'package ledger\npaths: {"rules/": "check", "src/": "impl"}\n');
  git("add", ".");
  git("commit", "-m", "base");
  git("branch", "topic");
  put("rules/main-only.rq", "");
  git("add", ".");
  git("commit", "-m", "base advances");
  const main = git("rev-parse", "HEAD").trim();
  git("checkout", "topic");
  put("src/topic.ts", "");
  git("add", ".");
  git("commit", "-m", "topic changes");
  assert.deepEqual(git("diff", "--name-only", "--no-renames", main, "HEAD").trim().split("\n"), ["rules/main-only.rq", "src/topic.ts"]);
  const changes = (base: string) => {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e",
      `import { changedDefinition } from ${JSON.stringify(import.meta.resolve("../../src/kernel/changes.ts"))};
       import { committedChanges } from ${JSON.stringify(import.meta.resolve("../../src/kernel/paths.ts"))};
       process.stdout.write(changedDefinition(["ledger/paths.cue"], committedChanges(process.argv[1])));`, base],
      { cwd: repo, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  assert.equal(changes(main), 'package ledger\nchanged: {"src/topic.ts":"impl"}\n');
  mkdirSync(join(repo, "rules"), { recursive: true });
  put("rules/topic.rq", "");
  git("add", ".");
  git("commit", "-m", "topic also changes a rule");
  assert.equal(changes(main), 'package ledger\nchanged: {"rules/topic.rq":"check","src/topic.ts":"impl"}\n');
});
