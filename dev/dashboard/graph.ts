import type { Issue } from "../roadmap/roadmap.ts";

const byNumber = (a: number, b: number) => a - b;

// 辺の向きは「先に終える Issue → それを待つ Issue」。合流点は何度たどっても 1 件。
export function dependencyTree(open: Issue[], blockers: Map<number, number[]>, occupied: Set<number>) {
  const nodes = new Map(open.map(issue => [issue.number, {
    issue, blockedBy: [] as number[], children: [] as number[], descendants: 0, cycle: false, ready: false,
  }]));
  for (const [id, node] of nodes) {
    node.blockedBy = [...new Set(blockers.get(id))].filter(n => nodes.has(n)).sort(byNumber);
    node.ready = node.blockedBy.length === 0 && !occupied.has(id);
    for (const n of node.blockedBy) nodes.get(n)!.children.push(id);
  }
  for (const [id, node] of nodes) {
    const seen = new Set<number>();
    const todo = [...node.children];
    while (todo.length) {
      const next = todo.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      todo.push(...nodes.get(next)!.children);
    }
    node.cycle = seen.delete(id);
    node.descendants = seen.size;
  }
  const bottlenecks = [...nodes.keys()].filter(n => nodes.get(n)!.descendants >= 3)
    .sort((a, b) => nodes.get(b)!.descendants - nodes.get(a)!.descendants || a - b).slice(0, 5);

  // 循環は解消が必要な箇所として別に示す。残る DAG で #43 までの最長経路を求める。
  const longest = new Map<number, number[]>();
  function pathTo(id: number): number[] {
    const node = nodes.get(id);
    if (!node || node.cycle) return [];
    const cached = longest.get(id);
    if (cached) return cached;
    let prefix: number[] = [];
    for (const n of node.blockedBy) {
      const path = pathTo(n);
      if (path.length > prefix.length) prefix = path;
    }
    const path = [...prefix, id];
    longest.set(id, path);
    return path;
  }
  const path = pathTo(43);

  // 木としては各 Issue を 1 度だけ描き、全ての親への参照を行に残す。根を持たない輪も拾う。
  const rows: { id: number; depth: number }[] = [];
  const visited = new Set<number>();
  function visit(id: number, depth: number) {
    if (visited.has(id)) return;
    visited.add(id);
    rows.push({ id, depth });
    for (const child of nodes.get(id)!.children.sort(byNumber)) visit(child, depth + 1);
  }
  if (path.length) visit(path[0], 0);
  for (const [id, node] of nodes) if (!node.blockedBy.length) visit(id, 0);
  for (const [id, node] of nodes) if (node.cycle) visit(id, 0);
  return { nodes, bottlenecks, path, rows };
}
