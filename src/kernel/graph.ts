import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { namedNode, quad, Store } from "oxigraph";
import { exportExpression, vetLedger } from "../external/cue.ts";

export type Violation = { rule: string; id: string; message: string; fix: string };

export { ledgerFiles } from "./ledger-files.ts";

export function loadGraph(files: string[]): { store: Store } | { diagnostic: string } {
  const diagnostic = vetLedger(files);
  if (diagnostic !== undefined) return { diagnostic };
  return { store: ledgerStore(files) };
}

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

export function ruleReq(filename: string): string | undefined {
  return /^((?:REQ|SPEC)-[0-9a-hjkmnp-tv-z]{4})\./.exec(filename)?.[1];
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

export function addVerificationEdges(store: Store, root: string): string[] {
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
  if (!existsSync(rules)) return [];
  const dir = realpathSync(rules);
  const paths: string[] = [];
  for (const file of readdirSync(dir, { withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith(".rq")) continue;
    const req = ruleReq(file.name);
    if (!req) continue;
    add(`rules/${encodeURIComponent(file.name)}`, req);
    paths.push(join(dir, file.name));
  }
  return paths.sort();
}

export function runRule(store: Store, rulePath: string): Violation[] {
  const filename = basename(rulePath);
  const rule = ruleReq(filename);
  if (!rule) throw new Error(`${filename}: rule filename must start with a REQ or SPEC ID`);
  try {
    // The SPARQL JSON header preserves the selected columns even when there are no rows.
    const json = store.query(readFileSync(rulePath, "utf8"), { results_format: "json" });
    const { head, results } = JSON.parse(json as string) as {
      head: { vars: string[] };
      results?: { bindings: Record<string, { value: unknown }>[] };
    };
    if (!results) throw new Error("rules must be SELECT queries");
    for (const key of ["id", "message", "fix"]) {
      if (!head.vars.includes(key)) throw new Error(`missing ?${key}`);
    }
    return results.bindings.map((row) => {
      const get = (key: string) => {
        const value = row[key]?.value;
        if (typeof value !== "string" || !value) throw new Error(`missing ?${key}`);
        return value;
      };
      return { rule, id: get("id"), message: get("message"), fix: get("fix") };
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${relative(process.cwd(), rulePath)}: ${message}`, { cause: error });
  }
}
