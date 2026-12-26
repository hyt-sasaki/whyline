// REQ-pap6: running `whyline init` again never overwrites what a person wrote. It only adds the files that are missing.
// One test on purpose: while REQ-pap6 is pending, every pending test must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { KIT, makeRepo } from "./run.ts";

test("whyline init again adds only what is missing", (t) => {
  const repo = makeRepo({ "README.md": "# product\n" });
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const init = (...args: string[]) => {
    const r = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "init", ...args], { cwd: repo, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, `whyline init ${args.join(" ")}\n${r.stderr}`);
  };
  const files = () => Object.fromEntries(readdirSync(repo, { recursive: true, encoding: "utf8" })
    .filter((path) => !/^\.git(\/|$)/.test(path) && statSync(join(repo, path)).isFile())
    .map((path) => [path, readFileSync(join(repo, path), "utf8")]));
  const placed = (run: () => void) => {
    const before = files();
    run();
    return Object.keys(files()).filter((path) => !(path in before)).sort();
  };

  const template = placed(() => init());
  const area = placed(() => init("area", "billing"));
  assert.ok(template.includes("ledger/paths.cue"), template.join("\n"));
  assert.ok(area.includes("src/billing/index.ts"), area.join("\n"));
  const again = () => { init(); init("area", "billing"); };

  // A person has edited every file and written some of their own.
  for (const path of [...template, ...area, "ledger/orders.cue", "src/billing/domain/price.ts", "src/main.ts"]) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), `edited by a person: ${path}\n`);
  }
  const edited = files();
  again();
  assert.deepEqual(files(), edited);

  // Any one missing file comes back, and nothing else changes.
  // A placeholder that only kept an empty layer in git may stay away once the layer has a file.
  for (const path of [...template, "src/billing/index.ts"]) {
    rmSync(join(repo, path));
    again();
    const { [path]: restored, ...rest } = files();
    const { [path]: _, ...others } = edited;
    assert.ok(restored !== undefined && restored !== edited[path], `${path} should come back from the template`);
    assert.deepEqual(rest, others, `only ${path} should change`);
    writeFileSync(join(repo, path), edited[path]);
  }
});
