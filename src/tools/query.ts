import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "query", category: "query" } as const satisfies ToolMeta;

const prefix = "PREFIX : <urn:harness:>\n";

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

// Keep this next to the query it explains. Callers pass it on instead of repeating the kinds.
const roadmapNote = "完了にできる GOAL、始められる GOAL、見直し条件のある決定を、1 行に 1 件で出します。完了条件を満たしていない進行中の GOAL と、実装待ちの要件は出ません。定義ファイル（ledger/）で確認してください。";

const roadmap = `
  SELECT ?next ?id WHERE {
    {
      ?goal a :Goal ; :id ?id ; :status "active" .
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
  const { acceptanceTests, ledgerFiles, loadGraph, runRule } = await import("../kernel/graph.ts");
  const kit = join(import.meta.dirname, "../..");
  const schema = join(kit, "ledger/schema.cue");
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
  const rows = graph.store.query(prefix + sparql);
  if (!Array.isArray(rows) || !rows.every((row) => row instanceof Map)) throw new Error("expected SELECT results");
  if (!isRoadmap && rows.length === 0) return;
  const unfinished = new Set<string>();
  if (isRoadmap) {
    // Select start candidates before simulating completion, so active predecessors still block them.
    graph.store.update(prefix + `
      DELETE { ?goal :status "active" }
      INSERT { ?goal :status "done" }
      WHERE  { ?goal a :Goal ; :status "active" }`);
    const spec = join(kit, "rules/SPEC-7hcx.goal-completion.rq");
    const rule = existsSync(spec) ? spec : join(kit, "rules/REQ-7hcx.goal-completion.rq");
    for (const { id } of runRule(graph.store, rule)) unfinished.add(id);
  }
  const shown = rows.filter((row) => !unfinished.has(row.get("id")!.value));
  if (isRoadmap) console.error(roadmapNote + (shown.length === 0 ? "\n該当する項目は 0 件です。" : ""));
  const tests = isImpact ? Map.groupBy(acceptanceTests("."), (file) => file.req) : undefined;
  for (const row of shown) {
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
