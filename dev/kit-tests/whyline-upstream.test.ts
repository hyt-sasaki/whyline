import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "../..");
const skill = "apm/.apm/skills/whyline-upstream/SKILL.md";

test("whyline-upstream names every kind that users write in the ledger", () => {
  // CUE lists the definitions, so neither the layout of the file nor values computed for JSON-LD matter here.
  const { $defs } = JSON.parse(execFileSync("cue", ["def", "ledger/schema.cue", "--out", "jsonschema"], { cwd: root, encoding: "utf8" })) as
    { $defs: Record<string, { properties?: { kind?: { const?: string } } }> };
  const kinds = new Set(Object.values($defs).flatMap(({ properties }) => properties?.kind?.const ?? []));
  assert.ok(kinds.size, "ledger/schema.cue から kind を読み取れませんでした。");

  const steps = readFileSync(join(root, skill), "utf8").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  const words = new Set(steps.match(/\w+/g));
  const missing = [...kinds].filter(kind => !words.has(kind) && !words.has(kind.toUpperCase()));
  assert.equal(missing.length, 0, `${skill} の手順に次の種類を追加してください。\n${missing.join("、")}`);
});
