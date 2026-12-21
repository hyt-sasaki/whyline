import { readFileSync } from "node:fs";

// Use the local schema for both checks. Never compile a pattern supplied by a PR.
export function idFormat() {
  const schema = readFileSync("ledger/schema.cue", "utf8");
  const id = /^#ID:\s*=~"\^\(([A-Z]+(?:\|[A-Z]+)*)\)-(\[[a-z0-9-]+\]\{\d+\})\$"/m.exec(schema);
  if (!id) throw new Error("ledger/schema.cue の #ID を読み取れません。dev/id-format.ts を確認してください。");
  return {
    prefixes: id[1].split("|").map((name) => name + "-"),
    pattern: new RegExp(`\\b(?:${id[1]})-${id[2]}\\b`, "g"),
  };
}
