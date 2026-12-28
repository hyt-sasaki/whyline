import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "../..");
const skill = "apm/.apm/skills/whyline-upstream/SKILL.md";

test("whyline-upstream names every kind that users write in the ledger", () => {
  const schema = readFileSync(join(root, "ledger/schema.cue"), "utf8");
  const generated = new Set([
    "Pending", // JSON-LD derives this from the markers in ledger/pending/.
    "Change", // whyline check supplies changed paths from the Git diff.
  ]);
  const kinds = new Set<string>();
  // The JSON-LD context maps kind to @type, which is not a kind name.
  for (const [, kind] of schema.replace(/\/\/.*/g, "").matchAll(/\bkind\s*:\s*"([^"]+)"/g)) {
    if (kind !== "@type" && !generated.has(kind)) kinds.add(kind);
  }
  assert.ok(kinds.size, "ledger/schema.cue から kind を読み取れませんでした。");

  const steps = readFileSync(join(root, skill), "utf8").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  const words = new Set(steps.match(/\w+/g));
  const missing = [...kinds].filter(kind => !words.has(kind) && !words.has(kind.toUpperCase()));
  assert.equal(missing.length, 0, `${skill} の手順に次の種類を追加してください。\n${missing.join("、")}`);
});
