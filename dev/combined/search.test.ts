import assert from "node:assert/strict";
import { test } from "node:test";
import { order, search, type Pull } from "./search.ts";

function pr(number: number, ...before: number[]): Pull {
  return { number, head: number.toString(16).padStart(40, "0"), before };
}

const batch = (...ids: number[]) => ids.map(n => pr(n));
const check = (...failed: string[]) => ({ failed, tree: "a".repeat(40), mergeMs: 1, setupMs: 2, checkMs: 3 });
const includes = (pulls: Pull[], ...ids: number[]) => ids.every(n => pulls.some(p => p.number === n));

test("先に入れる PR を優先し、同時に入れられる PR は番号順。待ちと循環を後続に伝える", () => {
  const { ordered, waiting } = order([pr(1, 4), pr(3, 7), pr(4), pr(2), pr(5, 3), pr(6, 8), pr(8, 6), pr(9, 6)]);
  assert.deepEqual(ordered.map(p => p.number), [2, 4, 1]);
  assert.deepEqual(waiting.map(p => p.number), [3, 5, 6, 8, 9]);
  assert.deepEqual(waiting.filter(p => p.reason.includes("循環")).map(p => p.number), [6, 8]);
});

test("対象なしなら走らせず、全体が通れば main も個々の PR も走らせ直さない", () => {
  const empty = search([], () => assert.fail());
  assert.equal(empty.status, "empty");
  const ok = search(batch(1, 2, 3), () => check());
  assert.equal(ok.status, "passed");
  assert.equal(ok.checks, 1);
  assert.equal(ok.additionalTrials, 0);
  assert.deepEqual(ok.trials.map(t => t.pulls), [[1, 2, 3]]);
  assert.deepEqual(ok.remaining, [1, 2, 3]);
});

test("同時に落ちた検査は別々に絞る。単独の失敗を組み合わせの失敗として示さない", () => {
  const tasks: (string | undefined)[] = [];
  const r = search(batch(1, 2, 3), (pulls, task) => {
    tasks.push(task);
    const failed = [];
    if (includes(pulls, 1, 2)) failed.push("tools");
    if (includes(pulls, 1)) failed.push("types");
    return check(...failed.filter(name => !task || name === task));
  });
  assert.deepEqual(r.groups.map(g => [g.pulls, "failed" in g && g.failed]), [
    [[1, 2], ["tools"]], [[1], ["types"]],
  ]);
  assert.deepEqual(r.remaining, [3]);
  assert.deepEqual(r.trials.map(t => t.task), tasks);
  assert.deepEqual(r.trials.filter(t => !("task" in t)).map(t => t.pulls), [[1, 2, 3], [], [3]]);
  for (const task of ["tools", "types"]) {
    assert.deepEqual(r.trials.filter(t => t.task === task).map(t => t.pulls), [[3], [1, 2], [2], [1]]);
  }
});

test("絞り込みで通った組も全検査で確かめ、別の失敗を見つける", () => {
  const r = search(batch(1, 2), (pulls, task) => {
    if (includes(pulls, 1)) return check("types");
    if (includes(pulls, 2) && !task) return check("tools");
    return check();
  });
  assert.deepEqual(r.trials.map(t => [t.pulls, t.task]), [
    [[1, 2], undefined], [[], undefined], [[2], "types"], [[1], "types"], [[2], undefined],
  ]);
  assert.deepEqual(r.groups.map(g => [g.pulls, "failed" in g && g.failed]), [[[1], ["types"]], [[2], ["tools"]]]);
  assert.deepEqual(r.remaining, []);
});

test("両半分をまたぐ 2 本を絞り、残った組を確かめる。同じ組は一度だけ試す", () => {
  const seen = new Set<string>();
  const r = search(batch(1, 2, 3, 4, 5, 6, 7, 8), pulls => {
    const key = pulls.map(p => p.number).join();
    assert.ok(!seen.has(key));
    seen.add(key);
    return includes(pulls, 2, 7) ? check("types") : check();
  });
  assert.equal(r.status, "failed");
  assert.deepEqual(r.groups[0].excluded, [2, 7]);
  assert.deepEqual(r.remaining, [1, 3, 4, 5, 6, 8]);
  for (const ids of [[1, 2, 3, 4], [5, 6, 7, 8], [2], [7], r.remaining]) assert.ok(seen.has(ids.join()));
});

test("単独の失敗と、同じ 3 本を重ねて初めて落ちる検査を別の組で示す", () => {
  const r = search(batch(1, 2, 3, 4, 5), pulls => {
    if (includes(pulls, 2)) return check("lint");
    if (includes(pulls, 1, 3, 5)) return check("types");
    return check();
  });
  assert.deepEqual(r.groups.map(g => g.pulls), [[2], [1, 3, 5]]);
  assert.deepEqual(r.remaining, [4]);
  for (const pair of [[1, 3], [1, 5], [3, 5]]) assert.ok(r.trials.some(t => t.pulls.join() === pair.join()));
});

test("依存する PR は前提ごと試し、前提が失敗した後続は未判定にする", () => {
  const group = [pr(1), pr(2, 1), pr(3, 2), pr(4)];
  const r = search(group, pulls => {
    if (includes(pulls, 2)) assert.ok(includes(pulls, 1));
    if (includes(pulls, 3)) assert.ok(includes(pulls, 2));
    return includes(pulls, 2) ? check("types") : check();
  });
  assert.deepEqual(r.groups, [{ pulls: [1, 2], required: [1], excluded: [2], deferred: [3], failed: ["types"] }]);
  assert.deepEqual(r.remaining, [1, 4]);
});

test("競合した位置より後の PR を巻き込まず、検査の失敗とも区別する", () => {
  const r = search(batch(1, 2, 3, 4), pulls => includes(pulls, 1, 3) ? { conflict: 3, mergeMs: 1 } : check());
  assert.deepEqual(r.groups, [{ pulls: [1, 3], required: [], excluded: [1, 3], deferred: [], conflict: 3 }]);
  assert.deepEqual(r.remaining, [2, 4]);
});

test("main だけでも落ちる検査は原因に数えず、別の失敗だけを絞る。残りを合格にしない", () => {
  const r = search(batch(255, 256, 260), pulls => includes(pulls, 260) ? check("workflow", "tools") : check("workflow"));
  assert.equal(r.status, "inconclusive");
  assert.deepEqual(r.baseline, ["workflow"]);
  assert.deepEqual(r.groups, [{ pulls: [260], required: [], excluded: [260], deferred: [], failed: ["tools"] }]);
  assert.deepEqual(r.remaining, [255, 256]);
  const all = search(batch(1, 2), () => check("workflow"));
  assert.deepEqual(all.groups, []);
  assert.equal(all.trials.length, 2);
});
