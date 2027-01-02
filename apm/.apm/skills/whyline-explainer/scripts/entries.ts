// ledger/ の要件と決定を、ID と欄ごとに比べる。
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** 名前ごとの、いまの形。前後で比べて、増減と変更を出す。 */
export type Entries = Map<string, string>;
type Entry = { name: string; text: string };
export type EntryDiff = { added: Entry[]; removed: Entry[]; changed: { name: string; before: string; after: string }[] };

export function compareEntries(before: Entries, after: Entries): EntryDiff {
  const missing = (from: Entries, entries: Entries) => [...from].filter(([name]) => !entries.has(name)).map(([name, text]) => ({ name, text }));
  return {
    added: missing(after, before),
    removed: missing(before, after),
    changed: [...before].flatMap(([name, text]) => {
      const now = after.get(name);
      return now === undefined || now === text ? [] : [{ name, before: text, after: now }];
    }),
  };
}

/** 要件、仕様、決定などを、「ID の 欄」ごとに分ける。 */
export function nodes(dir: string): Entries {
  const entries: Entries = new Map();
  const files = existsSync(join(dir, "ledger")) ? readdirSync(join(dir, "ledger")).filter(file => file.endsWith(".cue")) : [];
  if (!files.length) return entries;
  let output: string;
  try {
    output = execFileSync("cue", ["export", ...files.map(file => join("ledger", file)), "-e", "nodes", "--out", "json"],
      { cwd: dir, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, stdio: "pipe" });
  } catch (error) {
    const { code, stderr } = error as { code?: string; stderr?: string };
    throw new Error(code === "ENOENT" ? "cue が見つかりません。mise で入れたものは、mise exec -- node … で動かすと見つかります" : `ledger/ を読めません: ${stderr?.trim() || String(error)}`);
  }
  for (const [id, node] of Object.entries(JSON.parse(output) as Record<string, Record<string, unknown>>)) {
    for (const [field, value] of Object.entries(node)) entries.set(`${id} の ${field}`, typeof value === "string" ? value : JSON.stringify(value));
  }
  return entries;
}
