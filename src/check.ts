// whyline check: cue vet → JSON-LD → oxigraph → rules/*.rq
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "oxigraph";

export type Violation = { rule: string; id: string; message: string; fix: string };

// `cue vet ./ledger` would skip ledger/tasks/, so pass the files explicitly.
export function ledgerFiles(dir: string, schema = join(dir, "schema.cue")): string[] {
  const cueIn = (d: string) =>
    existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".cue")).map((f) => join(d, f)) : [];
  const files = [...cueIn(dir), ...cueIn(join(dir, "tasks"))];
  return files.includes(schema) ? files : [schema, ...files];
}

export function loadLedger(files: string[]): Store {
  execFileSync("cue", ["vet", "-c", ...files], { stdio: ["ignore", "inherit", "inherit"] });
  const jsonld = execFileSync("cue", ["export", ...files, "-e", "jsonld", "--out", "json"], {
    encoding: "utf8",
  });
  const store = new Store();
  store.load(jsonld, { format: "application/ld+json" });
  return store;
}

export function runRule(store: Store, rulePath: string): Violation[] {
  const rule = rulePath.split("/").pop() ?? rulePath;
  const rows = store.query(readFileSync(rulePath, "utf8"));
  if (!Array.isArray(rows)) throw new Error(`${rule}: rules must be SELECT queries`);
  return rows.map((row) => {
    const get = (k: string) => (row instanceof Map ? (row.get(k)?.value ?? "") : "");
    return { rule, id: get("id"), message: get("message"), fix: get("fix") };
  });
}

export function check(ledgerDir: string, rulesDir: string): Violation[] {
  const store = loadLedger(ledgerFiles(ledgerDir));
  return readdirSync(rulesDir)
    .filter((f) => f.endsWith(".rq"))
    .sort()
    .flatMap((f) => runRule(store, join(rulesDir, f)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const violations = check("ledger", "rules");
    for (const v of violations) console.log(`${v.rule}\t${v.id}\t${v.message}\tfix: ${v.fix}`);
    console.log(violations.length ? `${violations.length} violation(s)` : "ledger ok");
    process.exit(violations.length ? 1 : 0);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
