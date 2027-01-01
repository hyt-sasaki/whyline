import type { Issue } from "../github/responses.ts";

const byNumber = (a: number, b: number) => a - b;

function reachable(start: number[], next: (id: number) => number[]) {
  const seen = new Set<number>();
  const todo = [...start];
  while (todo.length) {
    const id = todo.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    todo.push(...next(id));
  }
  return seen;
}

// 管理者の番にない PR は「先に #番号」にだけ残し、行の順番はマージできる PR の間で決める。
export function mergeOrder<T extends { number: number; before: number[] }>(pulls: T[]) {
  const direct = new Map(pulls.map(p => [p.number, p.before]));
  const allBefore = new Map(pulls.map(p => [p.number, reachable(p.before, n => direct.get(n) ?? [])]));
  const pending = pulls.toSorted((a, b) => a.number - b.number).map(p => {
    const before = allBefore.get(p.number)!;
    // 互いにたどれる組だけを番号順にする。循環の外から待つ PR は輪の全員を待つ。
    const waiting = new Set<number>();
    for (const n of before) {
      const other = allBefore.get(n);
      if (other && (!other.has(p.number) || n < p.number)) waiting.add(n);
    }
    return { pull: { ...p, cycle: before.has(p.number) }, waiting };
  });
  const result = [];
  while (pending.length) {
    const index = pending.findIndex(item => !item.waiting.size);
    const [item] = pending.splice(index, 1);
    result.push(item.pull);
    for (const other of pending) other.waiting.delete(item.pull.number);
  }
  return result;
}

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
    const seen = reachable(node.children, n => nodes.get(n)!.children);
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
