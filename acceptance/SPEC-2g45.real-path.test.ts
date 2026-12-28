// SPEC-2g45: whether a path is outside the repository is decided by where it really is, not by how it is written.
// A link inside the repository let `rm -rf link/sub` delete files outside it.
// One test on purpose: while SPEC-2g45 is pending, every pending test must fail.
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "./run.ts";
import { chosen, each, guard, product, reason } from "./shell.ts";

test("rm -rf の行き先が外かを、リンクをたどった実体の場所で決める", async (t) => {
  const cwd = product(t, { "shell.rego": chosen("rm_rf_outside") });
  const other = tempDir("outside");
  mkdirSync(join(other, "sub"));
  mkdirSync(join(cwd, "docs/old"), { recursive: true });
  symlinkSync(other, join(cwd, "link"));
  symlinkSync("docs", join(cwd, "inner"));
  symlinkSync("loop", join(cwd, "loop"));
  const alias = join(other, "alias");
  symlinkSync(cwd, alias);

  const cases: [from: string, text: string, denied: boolean][] = [
    [cwd, "rm -rf link/sub", true],
    [cwd, "rm -rf link/*", true],
    [cwd, "rm -rf link/", true],
    [cwd, "rm -rf link/not-there/yet", true],
    [cwd, "rm -rf link/../x", true], // The parent of the link's target, not of the link.
    [cwd, "cd link && rm -rf sub", true],
    [cwd, "env -C link rm -rf sub", true],
    [cwd, "env -C link sh -c 'cd .. && rm -rf docs'", true], // The shell starts in the real folder, so cd .. leads out.
    [cwd, `rm -rf loop/x ${other}/sub`, true], // A link that leads nowhere must not hide the other arguments.
    // 対：リンクを通っても、消えるものが中にある
    [cwd, "rm -rf link", false],
    [cwd, "rm -rf inner/old", false],
    [cwd, "rm -rf inner/", false],
    [cwd, "rm -rf not-there/yet", false],
    [cwd, "env -C inner rm -rf old", false],
    [cwd, "cd link && cd .. && rm -rf docs", false], // cd .. goes back the way the shell came.
    [alias, "rm -rf docs", false],
    [alias, `rm -rf ${alias}/docs`, false],
    [alias, "rm -rf ../x", true],
  ];
  await each(cases, async ([from, text, denied]) => {
    const answer = reason(await guard(from, text), text);
    assert.equal(answer !== undefined, denied, `${text} (${from === alias ? "opened through a link" : "opened directly"}): ${answer}`);
  });
});
