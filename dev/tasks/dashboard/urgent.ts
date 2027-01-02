import type { Issue } from "../../modules/github/responses.ts";
import type { Pull } from "../../modules/roadmap/public.ts";

type OpenPull = Pull & { targets: number[]; closes: number[]; before: number[] };

// そのマージを直接待っている開いている作業。先の先までは数えない。同じ作業の Issue と PR は 1 件にする。
function waitingFor(group: OpenPull[], open: Issue[], blockers: Map<number, number[]>, pulls: OpenPull[]) {
  const done = new Set(group.flatMap(p => [p.number, ...p.closes]));
  const own = new Set(group.flatMap(p => p.closes));
  const issues = open.filter(i => !own.has(i.number) && blockers.get(i.number)?.some(n => done.has(n))).map(i => i.number);
  const counted = new Set(issues);
  const waiting = pulls.filter(p => !done.has(p.number) && p.before.some(n => done.has(n)) && !p.targets.some(n => counted.has(n)));
  return [...issues, ...waiting.map(p => p.number)].sort((a, b) => a - b);
}

// 急ぐ順。まとめてマージする Stacked PR は離さず、渡された順（先に入れる PR が上）を保つ。
export function urgent<T extends OpenPull>(queue: T[], all: { open: Issue[]; blockers: Map<number, number[]>; pulls: OpenPull[] },
  rank: (issues: number[]) => number) {
  return [...Map.groupBy(queue, p => p.stack ? `stack ${p.stack.id}` : p.number).values()].map(group => {
    const waits = waitingFor(group, all.open, all.blockers, all.pulls);
    return { group, waits, rank: rank(group.flatMap(p => p.targets)), first: Math.min(...group.map(p => p.number)) };
  }).sort((a, b) => b.rank - a.rank || b.waits.length - a.waits.length || a.first - b.first)
    .flatMap(({ group, waits }) => group.map(p => ({ ...p, waits })));
}
