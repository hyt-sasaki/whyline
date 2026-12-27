import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { namedNode, quad, Store } from "oxigraph";
import { vetDiagnostic } from "./evaluability.ts";

export type Violation = { rule: string; id: string; message: string; fix: string };

export { ledgerFiles } from "./ledger-files.ts";

function vetLedger(files: string[]): string | undefined {
  const result = spawnSync("cue", ["vet", "-c", ...files], { encoding: "utf8" });
  return vetDiagnostic(result);
}

type Graph = { store: Store; paths: Record<string, string>; kinds: Record<string, string> };

export function loadGraph(files: string[], additionalDefinition?: (paths: Graph["paths"]) => string): Graph | { diagnostic: string } {
  const diagnostic = vetLedger(files);
  if (diagnostic !== undefined) return { diagnostic };
  const read = (extra?: string) => JSON.parse(execFileSync("cue", [
    "export", ...files, ...(extra ? ["-"] : []), "-e", "[jsonld, paths, kinds]", "--out", "json",
  ], {
    input: extra,
    encoding: "utf8",
    stdio: [extra ? "pipe" : "ignore", "pipe", "pipe"],
  })) as [unknown, Graph["paths"], Graph["kinds"]];
  const [jsonld, paths, kinds] = read();
  const extra = additionalDefinition?.(paths);
  const store = new Store();
  store.load(JSON.stringify(extra ? read(extra)[0] : jsonld), { format: "application/ld+json" });
  return { store, paths, kinds };
}

export function pendingRules(store: Store): Set<string> {
  const namespace = "urn:harness:";
  return new Set(store.match(null, namedNode(namespace + "pending"), null)
    .map(({ object }) => object.value.slice(namespace.length)));
}

export function ruleReq(filename: string): string | undefined {
  return /^(REQ-[0-9a-hjkmnp-tv-z]{4})\./.exec(filename)?.[1];
}

export function acceptanceTests(root: string): { path: string; req: string | undefined }[] {
  const dir = join(root, "acceptance");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile() && file.name.endsWith(".test.ts"))
    .map((file) => join(file.parentPath, file.name)).sort()
    .map((path) => ({ path, req: ruleReq(basename(path)) }));
}

function addViewpoints(store: Store, root: string): void {
  const dir = join(root, ".apm", "skills", "design-viewpoints", "viewpoints");
  if (!existsSync(dir)) return;
  for (const file of readdirSync(dir, { withFileTypes: true })) {
    const id = file.isFile() ? /^(VIEW-[0-9a-hjkmnp-tv-z]{4})\.[^.].*\.md$/.exec(file.name)?.[1] : undefined;
    if (!id) continue;
    store.add(quad(
      namedNode(`urn:harness:${id}`),
      namedNode("http://www.w3.org/1999/02/22-rdf-syntax-ns#type"),
      namedNode("urn:harness:View"),
    ));
  }
}

export function addVerificationEdges(store: Store, root: string): void {
  addViewpoints(store, root);
  const add = (file: string, req: string) => store.add(quad(
    namedNode(`urn:harness:${file}`),
    namedNode("urn:harness:verifies"),
    namedNode(`urn:harness:${req}`),
  ));
  const acceptance = join(root, "acceptance");
  for (const { path, req } of acceptanceTests(root)) {
    if (req) add(`acceptance/${encodeURIComponent(relative(acceptance, path))}`, req);
  }
  const rules = join(root, "rules");
  if (!existsSync(rules)) return;
  for (const file of readdirSync(rules, { withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith(".rq")) continue;
    const req = ruleReq(file.name);
    if (req) add(`rules/${encodeURIComponent(file.name)}`, req);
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
