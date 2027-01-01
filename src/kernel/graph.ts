import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { namedNode, quad, Store } from "oxigraph";
import { exportExpression, vetLedger } from "../external/cue.ts";
import { ID_BODY, TESTED_ID } from "./id.ts";

export type Violation = { rule: string; id: string; message: string; fix: string };

export { ledgerFiles } from "./ledger-files.ts";

/** nodes は、グラフに入れる前の、定義ファイルに書いた形のままの 1 件ずつ。 */
export function loadGraph(files: string[]): { store: Store; nodes: LedgerNode[] } | { diagnostic: string } {
  const diagnostic = vetLedger(files);
  if (diagnostic !== undefined) return { diagnostic };
  const jsonld = JSON.parse(exportExpression(files, "jsonld")) as { "@graph": LedgerNode[] };
  return { store: ledgerStore(files, undefined, jsonld), nodes: jsonld["@graph"] };
}

type LedgerNode = Record<string, unknown>;

export function ledgerStore(files: string[], extra?: string, exported?: unknown): Store {
  // Reuse the initial export unless the committed diff adds facts to the graph.
  const jsonld = !extra && exported !== undefined ? JSON.stringify(exported)
    : exportExpression(files, "jsonld", { input: extra });
  const store = new Store();
  store.load(jsonld, { format: "application/ld+json" });
  return store;
}

export function pendingRules(store: Store): Set<string> {
  const namespace = "urn:harness:";
  return new Set(store.match(null, namedNode(namespace + "pending"), null)
    .map(({ object }) => object.value.slice(namespace.length)));
}

/** 要件と仕様などの文を、ID ごとに返す。 */
export function statements(store: Store): Map<string, string> {
  const namespace = "urn:harness:";
  return new Map(store.match(null, namedNode(namespace + "statement"), null)
    .map(({ subject, object }) => [subject.value.slice(namespace.length), object.value]));
}

export function ruleReq(filename: string): string | undefined {
  return new RegExp(`^(${TESTED_ID})\\.`).exec(filename)?.[1];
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
    const id = file.isFile() ? new RegExp(`^(VIEW-${ID_BODY})\\.[^.].*\\.md$`).exec(file.name)?.[1] : undefined;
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
