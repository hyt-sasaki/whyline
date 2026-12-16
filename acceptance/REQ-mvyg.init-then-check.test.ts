// REQ-mvyg: in an empty repository, `whyline init` lays out the template, and `mise run check` passes with nothing added.
// The repository comes from `mise run sandbox --keep`, which installs the kit from its packed tarball and runs init.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, rmSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { KIT, which } from "./run.ts";

function mise(cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  const r = spawnSync("mise", args, { cwd, env, encoding: "utf8", timeout: 120_000 });
  const lines = (r.stdout ?? "").split("\n").map((l) => l.trim()).filter((l) => l !== "");
  return { status: r.status, lines, out: `${r.stdout}\n${r.stderr}` };
}

test("init in an empty repository, then mise run check passes with nothing added", (t) => {
  assert.ok(which("mise"), "mise is not on PATH");

  const sandbox = mise(KIT, ["run", "sandbox", "--keep"]);
  assert.equal(sandbox.status, 0, sandbox.out);
  const dir = sandbox.lines.at(-1) ?? "";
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
  const trusted = [dir, process.env.MISE_TRUSTED_CONFIG_PATHS].filter(Boolean).join(delimiter);
  const check = mise(dir, ["run", "check"], { ...process.env, MISE_TRUSTED_CONFIG_PATHS: trusted });
  assert.equal(check.status, 0, check.out);
  const summary = JSON.parse(check.lines.at(-1) ?? "{}") as { violations?: number };
  assert.equal(summary.violations, 0, check.out);
});
