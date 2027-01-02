type Item = {
  kind: "Req" | "Spec"; id: string; goal: string; statement: string; verify: "test" | "manual";
  mark?: "undecided" | "may"; serves?: readonly string[];
};
type State = "pending" | "undecided" | "confirmed" | "manual" | "tested" | "may" | "specs" | "untested";

const settled: ReadonlySet<State> = new Set(["tested", "confirmed", "may"]);

const isItem = (node: Record<string, unknown>): node is Item => node.kind === "Req" || node.kind === "Spec";

/**
 * 要件と仕様の 1 件ずつの状態と、やることが残っているかを、ID の順に返す。
 * nodes は定義ファイルに書いた 1 件ずつ、waiting は実装待ちの ID、tests は受け入れテストのパスと、確かめる ID。
 */
export function requirementStates(
  nodes: Record<string, unknown>[], waiting: ReadonlySet<string>, tests: readonly { path: string; req: string | undefined }[],
) {
  const items = nodes.filter(isItem).sort((a, b) => a.id < b.id ? -1 : 1);
  const confirmed = new Set(nodes.flatMap(({ kind, confirmed: ids }) => kind === "Goal" && Array.isArray(ids) ? ids as string[] : []));
  const testsOf = Map.groupBy(tests, ({ req }) => req);
  const specsOf = (id: string) => items.filter(({ serves }) => serves?.includes(id));

  const state = ({ id, verify, mark }: Item): State => {
    if (waiting.has(id)) return "pending";
    if (mark === "undecided") return "undecided";
    if (verify === "manual") return confirmed.has(id) ? "confirmed" : "manual";
    if (testsOf.has(id)) return "tested";
    if (mark === "may") return "may";
    return specsOf(id).some((spec) => spec.mark !== "may") ? "specs" : "untested";
  };

  return items.map((item) => {
    const { id, kind, goal, statement } = item;
    const own = state(item);
    const specs = specsOf(id);
    return {
      id, kind, goal, statement, state: own,
      done: (own === "specs" || settled.has(own)) && specs.every((spec) => settled.has(state(spec))),
      tests: (testsOf.get(id) ?? []).map(({ path }) => path),
      specs: specs.map((spec) => spec.id),
    };
  });
}
