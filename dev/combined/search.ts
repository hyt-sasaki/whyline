import { mergeOrder } from "../dashboard/graph.ts";

export type Pull = { number: number; head: string; before: number[] };
export type Trial =
  | { conflict: number; mergeMs: number }
  | { failed: string[]; unstable?: string[]; tree: string; mergeMs: number; setupMs: number; checkMs: number };

export function order(pulls: Pull[]) {
  const ready = new Set<number>();
  const waiting = [];
  const ordered = [];
  for (const { cycle, ...pull } of mergeOrder(pulls)) {
    const missing = pull.before.filter(n => !ready.has(n));
    if (cycle || missing.length) {
      waiting.push({ number: pull.number, reason: cycle ? "先に入れる PR が循環" : "先に入れる PR 待ち", missing });
      continue;
    }
    ready.add(pull.number);
    ordered.push(pull);
  }
  return { ordered, waiting };
}

const numbers = (pulls: Pull[]) => pulls.map(p => p.number);

// 先に入れる PR を外したら、それを待つ PR も外す。残した組の順序は変えない。
function without(pulls: Pull[], removed: number[]) {
  const absent = new Set(removed);
  return pulls.filter(p => {
    if (p.before.some(n => absent.has(n))) absent.add(p.number);
    return !absent.has(p.number);
  });
}

// 両半分が通っても、境目をまたぐ組がある。外す単位を半分ずつ細かくし、
// どの 1 本を外しても同じ検査が落ちなくなるまで絞る。
function narrow(pulls: Pull[], fails: (subset: Pull[]) => boolean) {
  let group = pulls;
  for (let size = Math.ceil(group.length / 2); group.length > 1;) {
    let reduced = false;
    for (let i = 0; i < group.length; i += size) {
      const subset = without(group, numbers(group.slice(i, i + size)));
      if (!subset.length || !fails(subset)) continue;
      group = subset;
      size = Math.ceil(group.length / 2);
      reduced = true;
      break;
    }
    if (reduced) continue;
    if (size === 1) break;
    size = Math.ceil(size / 2);
  }
  return group;
}

export function search(ordered: Pull[], run: (pulls: Pull[], task?: string) => Trial) {
  const trials = new Map<string, Trial & { pulls: number[]; task?: string }>();
  function test(pulls: Pull[], task?: string) {
    const ids = numbers(pulls);
    // 残った組の全検査に、絞り込みで 1 つだけ動かした結果を使わない。
    const key = JSON.stringify([ids, task]);
    const known = trials.get(key);
    if (known) return known;
    const trial = run(pulls, task);
    const result = { pulls: ids, ...trial, ...(task !== undefined && "failed" in trial ? { task } : {}) };
    trials.set(key, result);
    return result;
  }
  const groups = [];
  let remaining = ordered;
  let baseline: string[] = [];
  while (remaining.length) {
    const result = test(remaining);
    if ("failed" in result && !result.failed.length) break;
    const findings: { group: Pull[]; cause: { conflict: number } | { failed: string[] } }[] = [];
    if ("conflict" in result) {
      const prefix = remaining.slice(0, result.pulls.indexOf(result.conflict) + 1);
      const group = narrow(prefix, subset => {
        if (!subset.some(p => p.number === result.conflict)) return false;
        const smaller = test(subset);
        return "conflict" in smaller && smaller.conflict === result.conflict;
      });
      findings.push({ group, cause: { conflict: result.conflict } });
    } else {
      const main = test([]);
      if ("conflict" in main) throw new Error("main だけで競合しました。");
      baseline = main.failed;
      // 別の検査が単独でも落ちるとき、それまで組み合わせの失敗として扱わない。
      for (const task of result.failed) {
        if (baseline.includes(task)) continue;
        const group = narrow(remaining, subset => {
          const smaller = test(subset, task);
          return "failed" in smaller && smaller.failed.includes(task);
        });
        findings.push({ group, cause: { failed: [task] } });
      }
    }
    if (!findings.length) break;
    // 前提を外したまま後続だけを試せない。前提は残して、ほかの PR ともう一度確かめる。
    const remove = [];
    for (const { group, cause } of findings) {
      const required = new Set(group.flatMap(p => p.before));
      const excluded = numbers(group).filter(n => !required.has(n));
      const rest = without(remaining, excluded);
      const deferred = numbers(remaining).filter(n => !excluded.includes(n) && !rest.some(p => p.number === n));
      groups.push({ pulls: numbers(group), required: [...required], excluded, deferred, ...cause });
      remove.push(...excluded);
    }
    remaining = without(remaining, remove);
  }
  const status = !ordered.length ? "empty" : baseline.length ? "inconclusive" : groups.length ? "failed" : "passed";
  const attempts = [...trials.values()];
  return { status, baseline, groups, remaining: numbers(remaining), trials: attempts,
    checks: attempts.filter(t => "failed" in t).length, additionalTrials: Math.max(0, attempts.length - 1) };
}
