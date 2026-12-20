import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { missingArtifacts } from "../.github/workflows/artifacts-needed.ts";

const head = "a".repeat(40);
const base = "b".repeat(40);
const cli = fileURLToPath(new URL("./artifacts-put.ts", import.meta.url));

test("載せるタスクは検査が失敗したら PUT せず、成功した本文に現 head の印を足す", () => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-artifacts-test-"));
  try {
    const stub = (name: string, script: string) => writeFileSync(join(dir, name), "#!/bin/sh\nset -eu\n" + script,
      { mode: 0o700 });
    stub("git", 'printf "%s\\n" "$TEST_HEAD"');
    stub("mise", 'test "$*" != ""\nprintf "%s" "$*" > "$TEST_DIR/check-call"\nexit "$TEST_CHECK_EXIT"');
    stub("gh", `if [ "$2" != -X ]; then
  printf '%s\\t%s\\n' "$TEST_BASE" "$TEST_HEAD"
  exit
fi
for arg in "$@"; do
  case "$arg" in
    body=@*) cp "\${arg#body=@}" "$TEST_DIR/uploaded";;
    commit_oid=*) printf '%s' "\${arg#commit_oid=}" > "$TEST_DIR/commit";;
  esac
done`);
    const file = join(dir, "explainer.html");
    const html = "<!doctype html><p>変更の説明</p>";
    writeFileSync(file, html);
    const run = (code: string) => spawnSync(process.execPath, [cli, "1", "explainer", file], {
      encoding: "utf8",
      env: { ...process.env, PATH: dir + ":" + process.env.PATH, TEST_DIR: dir,
        TEST_HEAD: head, TEST_BASE: base, TEST_CHECK_EXIT: code },
    });
    const fail = run("1");
    assert.equal(fail.status, 1, fail.stderr);
    assert.match(fail.stderr, /載せませんでした/);
    assert.equal(existsSync(join(dir, "uploaded")), false);
    assert.match(readFileSync(join(dir, "check-call"), "utf8"), /^run explainer:check -- /);

    const pass = run("0");
    assert.equal(pass.status, 0, pass.stderr);
    const body = readFileSync(join(dir, "uploaded"), "utf8");
    const commit_oid = readFileSync(join(dir, "commit"), "utf8");
    assert.equal(body, `${html}\n<!-- explainer-check: ok ${head} -->\n`);
    assert.equal(commit_oid, head);
    assert.deepEqual(missingArtifacts(["explainer"], head, [{ name: "explainer", type: "embedded_html",
      commit_oid, body }]), []);
    assert.equal(readFileSync(file, "utf8"), html);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
