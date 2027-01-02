import { join } from "node:path";
import { CannotEvaluate } from "../external/cannot-evaluate.ts";
import { reportStop, unusableArgs } from "../kernel/evaluability.ts";
import type { ToolMeta } from "../kernel/permissions.ts";
import { requirementStates } from "../kernel/requirement-state.ts";

export const meta = { name: "query", category: "query", usage: "whyline query impact <ID> | whyline query roadmap | whyline query requirements | whyline query goals | whyline query groups | whyline query decisions" } as const satisfies ToolMeta;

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
export const roadmapNote = "開発の前提（next が context の行）に続けて、完了にできる GOAL、始められる GOAL、見直し条件のある決定を、1 行に 1 件で出します。前提は使われ方と、次に増えるもの・増やさないもので、confirmed がないものは人の確認を受けていません。完了条件を満たしていない進行中の GOAL は前提だけを出し、実装待ちの要件は出しません。定義ファイル（ledger/）で確認してください。";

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
      FILTER NOT EXISTS { ?decision :status "superseded" }
      VALUES (?next ?rank) { ("revisit" 3) }
    }
  } ORDER BY ?rank ?id`;

type Node = Record<string, unknown>;

const ofKind = (nodes: Node[], kind: string) => nodes.filter((node) => node.kind === kind);

/** ID の順に並べる。 */
const byId = (nodes: Node[]) => nodes.sort((a, b) => String(a.id) < String(b.id) ? -1 : 1);

// 定義ファイルの種類ごとの一覧。項目を足すのはあとからでもできるが、減らすと使う側が壊れる。使う場面のあるものだけを出す。
// グループ（GROUP）だけは、定義ファイルに書いた順に意味があるので、並べ替えない。
const lists = new Map([
  ["goals", { kind: "Goal", fields: ["id", "title", "status", "after"], order: byId }],
  ["groups", { kind: "Group", fields: ["id", "title", "reqs"], order: (nodes: Node[]) => nodes }],
  ["decisions", { kind: "Decision", fields: ["id", "title", "status", "why", "depends_on"], order: byId }],
]);

// 作業を始める AI に渡す開発の前提。まだ始まっていない GOAL の使われ方と、終わった GOAL の方向は、いまの作業に関わらない。
const contextFields: Record<string, string[]> = { active: ["need", "usage", "direction"], done: ["usage"], planned: ["direction"] };

function contexts(nodes: Node[]): object[] {
  return byId(ofKind(nodes, "Goal")).flatMap((goal) => {
    const fields = (contextFields[String(goal.status)] ?? []).filter((key) => key in goal).map((key) => [key, goal[key]] as const);
    return fields.length > 0 ? [{ next: "context", id: goal.id, ...Object.fromEntries(fields) }] : [];
  });
}

async function query(args: string[]): Promise<void> {
  const [name, from] = args;
  const isImpact = name === "impact" && args.length === 2 && from !== "";
  const isRoadmap = name === "roadmap" && args.length === 1;
  const isRequirements = name === "requirements" && args.length === 1;
  const list = args.length === 1 ? lists.get(name) : undefined;
  if (!isImpact && !isRoadmap && !isRequirements && !list) {
    throw unusableArgs(meta, args);
  }
  const { acceptanceTests, ledgerFiles, loadGraph, pendingRules, runRule } = await import("../kernel/graph.ts");
  const kit = join(import.meta.dirname, "../..");
  const schema = join(kit, "ledger/schema.cue");
  const graph = loadGraph(ledgerFiles(join(process.cwd(), "ledger"), schema));
  if ("diagnostic" in graph) throw new CannotEvaluate(`定義ファイル（ledger/）に誤りがあります。\n${graph.diagnostic}`, "上に出た場所を直し、whyline check で確かめてください。");

  if (isRequirements) {
    console.error("done は、テストの合格を表しません。合格したかは whyline test で確かめてください。");
    for (const row of requirementStates(graph.nodes, pendingRules(graph.store), acceptanceTests("."))) console.log(JSON.stringify(row));
    return;
  }

  if (list) {
    for (const node of list.order(ofKind(graph.nodes, list.kind))) {
      console.log(JSON.stringify(Object.fromEntries(list.fields.map((field) => [field, node[field]]))));
    }
    return;
  }

  let sparql = roadmap;
  if (isImpact) {
    const { literal, namedNode } = await import("oxigraph");
    // Only interpolate the ledger's RDF term, never the command-line argument.
    const [origin] = graph.store.match(null, namedNode("urn:harness:id"), literal(from));
    if (!origin) throw new CannotEvaluate(`${from} は定義ファイルにありません。`, "ledger/ に書いてある ID を付けて、whyline query impact <ID> を実行してください。");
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
    const rule = join(kit, "rules/SPEC-7hcx.goal-completion.rq");
    for (const { id } of runRule(graph.store, rule)) unfinished.add(id);
  }
  const shown = rows.filter((row) => !unfinished.has(row.get("id")!.value));
  if (isRoadmap) {
    console.error(roadmapNote + (shown.length === 0 ? "\n該当する項目は 0 件です。" : ""));
    for (const context of contexts(graph.nodes)) console.log(JSON.stringify(context));
  }
  const tests = isImpact ? Map.groupBy(acceptanceTests("."), (file) => file.req) : undefined;
  for (const row of shown) {
    const id = row.get("id")!.value;
    console.log(JSON.stringify(tests
      ? { req: id, tests: (tests.get(id) ?? []).map(({ path }) => path) }
      : { next: row.get("next")!.value, id }));
  }
}

if (import.meta.main) {
  try {
    await query(process.argv.slice(2));
  } catch (error) {
    process.exitCode = reportStop(error);
  }
}
