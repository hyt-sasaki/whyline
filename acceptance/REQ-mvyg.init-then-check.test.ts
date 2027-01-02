// REQ-mvyg: in an empty repository, `whyline init` lays out the template, and `mise run check` passes with nothing added.
// The repository comes from `mise run sandbox --keep`, which installs the kit from its packed tarball and runs init.
import assert from "node:assert/strict";
import { existsSync, lstatSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { KIT, mise } from "../test-support/run.ts";

const lastLine = (stdout: string) => stdout.trim().split("\n").at(-1)!.trim();

test("空のリポジトリで init を実行すると、何も足さなくても mise run check が通る", (t) => {
  const sandbox = mise(KIT, "run", "sandbox", "--keep");
  assert.equal(sandbox.status, 0, sandbox.out);
  const dir = lastLine(sandbox.stdout);
  assert.ok(dir && existsSync(join(dir, ".git")), `the last line should be the kept repository's path:\n${sandbox.out}`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  // The kit comes in as the distributed package, not as a link to this checkout.
  const kit = join(dir, "node_modules", "@whyline", "kit");
  assert.ok(existsSync(kit) && !lstatSync(kit).isSymbolicLink(), "node_modules/@whyline/kit should be an installed package");

  // The template is in place.
  assert.ok(existsSync(join(dir, "mise.toml")), "init should place mise.toml");
  const ledger = join(dir, "ledger");
  assert.ok(existsSync(ledger) && readdirSync(ledger).some((f) => f.endsWith(".cue")), "init should place ledger/*.cue");

  // A person trusts the new mise.toml once; nothing else is added.
  const check = mise(dir, "run", "check");
  assert.equal(check.status, 0, check.out);
  const summary = JSON.parse(lastLine(check.stdout)) as { violations?: number };
  assert.equal(summary.violations, 0, check.out);
});
