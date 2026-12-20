import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox } from "./sandbox.ts";

const root = join(import.meta.dirname, "../scenarios");

for (const scenario of readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
  if (!scenario.isDirectory()) continue;
  const folder = join(root, scenario.name);
  const files = readdirSync(folder).sort();
  const steps = files.filter((file) => /^\d{2}-.+\.patch$/.test(file));
  const bad = files.filter((file) => /^bad-.+\.patch$/.test(file));
  assert.ok(bad.length, `${scenario.name}: bad-*.patch がありません`);
  sandbox((dir) => {
    const apply = (patch: string, ...flags: string[]) =>
      execFileSync("git", ["apply", ...flags, "--", join(folder, patch)], { cwd: dir });
    function check(patch: string, expectFile: string) {
      const label = `${scenario.name}/${patch}`;
      const expected = JSON.parse(readFileSync(join(folder, expectFile), "utf8"));
      assert.ok([0, 1, 2].includes(expected.exit), `${label}: exit が不正です`);
      assert.ok(expected.rules === undefined || (
        Array.isArray(expected.rules) && expected.rules.every((rule: unknown) => typeof rule === "string")
      ), `${label}: rules が不正です`);
      const result = spawnSync(join(dir, "node_modules", ".bin", "whyline"), ["check"], { cwd: dir, encoding: "utf8" });
      if (result.error) throw result.error;
      assert.equal(result.status, expected.exit, `${label}: ${result.stdout}\n${result.stderr}`);
      if (expected.rules !== undefined) {
        const rules = new Set<string>();
        for (const line of result.stdout.trim().split("\n").filter(Boolean)) {
          const row = JSON.parse(line);
          if (row.verdict === "violation") rules.add(row.rule);
        }
        assert.deepEqual(rules, new Set(expected.rules), label);
      }
      console.log(`${label}: exit ${result.status}${expected.rules ? ` (${[...new Set(expected.rules)].join(", ")})` : ""}`);
    }
    for (const patch of steps) {
      apply(patch);
      check(patch, `${patch.slice(0, 2)}.expect.json`);
    }
    for (const patch of bad) {
      apply(patch);
      try {
        check(patch, patch.replace(/\.patch$/, ".expect.json"));
      } finally {
        apply(patch, "--reverse");
      }
    }
  });
}
