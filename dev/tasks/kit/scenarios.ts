import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { gitOutput } from "../../modules/external/git.ts";
import { sandbox } from "./sandbox.ts";

const root = join(import.meta.dirname, "../../../scenarios");
const base = "refs/remotes/origin/main";
type Expected = { exit: number; rules?: string[]; pending?: string[] };
type Step = { patch: string; expected: Expected & { test?: Expected; route?: string; after?: string } };

// Even when invoked from a Git hook, sandbox() and its children must use only the temporary repository.
for (const name of gitOutput(["rev-parse", "--local-env-vars"]).trim().split("\n")) {
  delete process.env[name];
}

function invoke(dir: string, label: string, command: "check" | "test" | "route", exit: number) {
  assert.ok([0, 1, 2].includes(exit), `${label}: exit が不正です`);
  const result = spawnSync(join(dir, "node_modules", ".bin", "whyline"), [command], { cwd: dir, encoding: "utf8" });
  if (result.error) throw result.error;
  assert.equal(result.status, exit, `${label}: ${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function verify(dir: string, label: string, command: "check" | "test", expected: Expected) {
  const stdout = invoke(dir, label, command, expected.exit);
  const actual = { rules: new Set<string>(), pending: new Set<string>() };
  if (expected.rules !== undefined || expected.pending !== undefined) {
    for (const line of stdout.trim().split("\n").filter(Boolean)) {
      const row = JSON.parse(line) as { verdict?: string; rule: string; id: string };
      if (row.verdict === "violation") actual.rules.add(row.rule);
      if (row.verdict === "pending") actual.pending.add(row.id);
    }
  }
  for (const key of ["rules", "pending"] as const) {
    const ids = expected[key];
    if (ids === undefined) continue;
    assert.ok(Array.isArray(ids) && ids.every((id) => typeof id === "string"), `${label}: ${key} が不正です`);
    assert.deepEqual(actual[key], new Set(ids), `${label}: ${key}`);
  }
  const details = [...actual.rules, ...Array.from(actual.pending, (id) => `pending ${id}`)];
  console.log(`${label}: exit ${expected.exit}${details.length ? ` (${details.join(", ")})` : ""}`);
}

for (const scenario of readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
  if (!scenario.isDirectory()) continue;
  const folder = join(root, scenario.name);
  const files = readdirSync(folder).sort();
  const read = (patch: string, name: string): Step => ({
    patch, expected: JSON.parse(readFileSync(join(folder, `${name}.expect.json`), "utf8")) as Step["expected"],
  });
  const steps = files.filter((file) => /^\d{2}-.+\.patch$/.test(file))
    .map((patch) => read(patch, patch.slice(0, 2)));
  const bad = files.filter((file) => /^bad-.+\.patch$/.test(file))
    .map((patch) => read(patch, basename(patch, ".patch")));
  assert.ok(bad.length, `${scenario.name}: bad-*.patch がありません`);
  for (const { patch, expected } of bad) {
    assert.ok(expected.after === undefined || steps.some((step) => step.patch.slice(0, 2) === expected.after),
      `${scenario.name}/${patch}: after が不正です`);
  }
  sandbox((dir) => {
    // A product installs these itself: pending tests are type-checked, and the UC-16 rule runs dependency-cruiser.
    if ([...steps, ...bad].some(({ expected }) => expected.test !== undefined)) {
      for (const name of ["typescript", "@types", "dependency-cruiser"]) {
        symlinkSync(join(import.meta.dirname, "../../../node_modules", name), join(dir, "node_modules", name), "dir");
      }
      // `apm install` puts apm/ there as it is. The UC-16 rule loads its settings.
      cpSync(join(import.meta.dirname, "../../../apm"), join(dir, "apm_modules/hyt-sasaki/whyline/apm"), { recursive: true });
    }
    const git = (...args: string[]) => gitOutput(["-c", "core.hooksPath=/dev/null", ...args], { cwd: dir });
    function run({ patch, expected }: Step) {
      git("apply", "--index", "--", join(folder, patch));
      git("-c", "user.name=Whyline Sandbox", "-c", "user.email=sandbox@example.invalid",
        "-c", "commit.gpgsign=false", "commit", "-qm", patch);
      const label = `${scenario.name}/${patch}`;
      const checkOnly = expected.test === undefined && expected.route === undefined;
      verify(dir, checkOnly ? label : `${label} (whyline check)`, "check", expected);
      if (expected.test !== undefined) verify(dir, `${label} (whyline test)`, "test", expected.test);
      if (expected.route !== undefined) {
        const routeLabel = `${label} (whyline route)`;
        const { route } = JSON.parse(invoke(dir, routeLabel, "route", 0)) as { route: string };
        assert.equal(route, expected.route, routeLabel);
        console.log(`${routeLabel}: ${route}`);
      }
    }
    function tryBad(after?: string) {
      for (const step of bad) {
        if (step.expected.after !== after) continue;
        try {
          run(step);
        } finally {
          // Only a successful numbered step advances the base.
          git("reset", "--hard", base);
        }
      }
    }
    git("update-ref", base, "HEAD");
    for (const step of steps) {
      run(step);
      git("update-ref", base, "HEAD");
      tryBad(step.patch.slice(0, 2));
    }
    tryBad();
  });
}
