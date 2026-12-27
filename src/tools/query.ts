import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "query", category: "query" } as const satisfies ToolMeta;

function impact(from: string): string {
  return `
    SELECT DISTINCT ?id WHERE {
      VALUES ?kind { :Req :Spec }
      ?req a ?kind .
      { ?req :goal/:after* ${from} }
      UNION { ${from} :reqs ?req }
      UNION { VALUES ?req { ${from} } }
      UNION { ?req :goal/:deferred_by ${from} }
      UNION {
        ${from} a :Decision .
        # Follow decisions that depend on the origin, then their REQ, SPEC or GOAL references.
        ?decision :depends_on+ ${from} ; :depends_on/(:reqs|^:goal)? ?req .
      }
      ?req (^:serves|^:refers)*/:id ?id .
    } ORDER BY ?id`;
}

const roadmap = `
  SELECT ?next ?id WHERE {
    {
      ?goal a :Goal ; :id ?id ; :status "active" .
      FILTER EXISTS { ?goal :done_when ?req }
      FILTER NOT EXISTS {
        ?goal :done_when ?req .
        FILTER (NOT EXISTS { ?req a :Req } ||
                EXISTS { ?marker :pending ?req } ||
                (EXISTS { ?req :verify "manual" } && NOT EXISTS { ?goal :confirmed ?req }))
      }
      VALUES (?next ?rank) { ("finish" 1) }
    } UNION {
      ?goal a :Goal ; :id ?id ; :status "planned" .
      FILTER NOT EXISTS {
        ?goal :after ?predecessor .
        FILTER NOT EXISTS { ?predecessor a :Goal ; :status "done" }
      }
      VALUES (?next ?rank) { ("start" 2) }
    } UNION {
      ?decision a :Decision ; :id ?id ; :revisit_if ?condition .
      VALUES (?next ?rank) { ("revisit" 3) }
    }
  } ORDER BY ?rank ?id`;

async function query(args: string[]): Promise<void> {
  const [name, from] = args;
  const isImpact = name === "impact" && args.length === 2 && from !== "";
  const isRoadmap = name === "roadmap" && args.length === 1;
  if (!isImpact && !isRoadmap) {
    throw new Error("Usage: whyline query impact <ID> | whyline query roadmap");
  }
  const { acceptanceTests, ledgerFiles, loadGraph } = await import("../kernel/graph.ts");
  const schema = join(import.meta.dirname, "../../ledger/schema.cue");
  const graph = loadGraph(ledgerFiles(join(process.cwd(), "ledger"), schema));
  if ("diagnostic" in graph) throw new Error(graph.diagnostic);

  let sparql = roadmap;
  if (isImpact) {
    const { literal, namedNode } = await import("oxigraph");
    // Only interpolate the ledger's RDF term, never the command-line argument.
    const [origin] = graph.store.match(null, namedNode("urn:harness:id"), literal(from));
    if (!origin) throw new Error(`${from} は定義ファイルにありません`);
    sparql = impact(origin.subject.toString());
  }
  const rows = graph.store.query("PREFIX : <urn:harness:>\n" + sparql);
  if (!Array.isArray(rows) || !rows.every((row) => row instanceof Map)) throw new Error("expected SELECT results");
  if (rows.length === 0) return;
  const tests = isImpact ? Map.groupBy(acceptanceTests("."), (file) => file.req) : undefined;
  for (const row of rows) {
    const id = row.get("id")!.value;
    console.log(JSON.stringify(tests
      ? { req: id, tests: (tests.get(id) ?? []).map(({ path }) => path) }
      : { next: row.get("next")!.value, id }));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await query(process.argv.slice(2));
  } catch (error) {
    console.error(CANNOT_EVALUATE_PREFIX, error instanceof Error ? error.message : error);
    process.exitCode = CANNOT_EVALUATE;
  }
}
