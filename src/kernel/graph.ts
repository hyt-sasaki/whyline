import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { namedNode, quad, Store } from "oxigraph";
import { vetDiagnostic } from "./evaluability.ts";

export type Violation = { rule: string; id: string; message: string; fix: string };

export function ledgerFiles(dir: string, schema = join(dir, "schema.cue")): string[] {
  const cueIn = (d: string) => readdirSync(d).filter((f) => f.endsWith(".cue")).sort().map((f) => join(d, f));
  const pending = join(dir, "pending");
  let files: string[];
  try {
    files = cueIn(dir);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new Error("ledger/ が見つかりません。定義ファイルのあるリポジトリの最上位で実行してください。");
    }
    throw error;
  }
  if (existsSync(pending)) files.push(...cueIn(pending));
  return files.includes(schema) ? files : [schema, ...files];
}

function vetLedger(files: string[]): string | undefined {
  const result = spawnSync("cue", ["vet", "-c", ...files], { encoding: "utf8" });
  return vetDiagnostic(result);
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

export function pendingRules(store: Store): Set<string> {
  const namespace = "urn:harness:";
  return new Set(store.match(null, namedNode(namespace + "pending"), null)
    .map(({ object }) => object.value.slice(namespace.length)));
}

export function ruleReq(filename: string): string | undefined {
  return /^(REQ-[0-9a-hjkmnp-tv-z]{4})\./.exec(filename)?.[1];
}

export function addVerificationEdges(store: Store, root: string): void {
  for (const [folder, suffix] of [["acceptance", ".test.ts"], ["rules", ".rq"]] as const) {
    const dir = join(root, folder);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith(suffix)) continue;
      const req = ruleReq(file.name);
      if (!req) continue;
      store.add(quad(
        namedNode(`urn:harness:${folder}/${encodeURIComponent(file.name)}`),
        namedNode("urn:harness:verifies"),
        namedNode(`urn:harness:${req}`),
      ));
    }
  }
}

export function runRule(store: Store, rulePath: string): Violation[] {
  const filename = basename(rulePath);
  const rule = ruleReq(filename);
  if (!rule) throw new Error(`${filename}: rule filename must start with a REQ ID`);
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
