import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { Store } from "oxigraph";

export type Violation = { rule: string; id: string; message: string; fix: string };

export function ledgerFiles(dir: string, schema = join(dir, "schema.cue")): string[] {
  const cueIn = (d: string) => readdirSync(d).filter((f) => f.endsWith(".cue")).sort().map((f) => join(d, f));
  const tasks = join(dir, "tasks");
  const files = [...cueIn(dir), ...(existsSync(tasks) ? cueIn(tasks) : [])];
  return files.includes(schema) ? files : [schema, ...files];
}

function vetLedger(files: string[]): string | undefined {
  const result = spawnSync("cue", ["vet", "-c", ...files], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status === 0) return;
  const diagnostic = result.stderr.trim();
  if (result.status === 1 && diagnostic) return diagnostic;
  throw new Error(`cue vet: ${result.signal ?? result.status}${diagnostic ? `: ${diagnostic}` : ""}`);
}

export function loadGraph(files: string[]): { store: Store } | { diagnostic: string } {
  const diagnostic = vetLedger(files);
  if (diagnostic !== undefined) return { diagnostic };
  const jsonld = execFileSync("cue", ["export", ...files, "-e", "jsonld", "--out", "json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const store = new Store();
  store.load(jsonld, { format: "application/ld+json" });
  return { store };
}

export function runRule(store: Store, rulePath: string): Violation[] {
  const rule = basename(rulePath);
  const rows = store.query(readFileSync(rulePath, "utf8"));
  if (!Array.isArray(rows)) throw new Error(`${rule}: rules must be SELECT queries`);
  return rows.map((row) => {
    if (!(row instanceof Map)) throw new Error(`${rule}: rules must be SELECT queries`);
    const get = (key: string) => {
      const value = row.get(key)?.value;
      if (!value) throw new Error(`${rule}: missing ?${key}`);
      return value;
    };
    return { rule, id: get("id"), message: get("message"), fix: get("fix") };
  });
}
