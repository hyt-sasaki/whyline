import assert from "node:assert/strict";
import { test } from "node:test";
import { capabilities, cellState } from "./capabilities.ts";
import { dashboard } from "./data.ts";
import { capabilityFixture, now } from "./fixture.ts";
import type { Requirement } from "./progress.ts";

test("マスは未テスト、実装待ち、手動確認、テストありの順で、全件が未実装のときだけ未実装", () => {
  const states = ["untested", "pending", "manual", "tested", "planned"] as const;
  for (const [i, state] of states.entries()) {
    const mixed = states.slice(i).map(value => ({ state: value }));
    assert.equal(cellState(mixed), state);
    assert.equal(cellState(mixed.reverse()), state);
    assert.equal(cellState([{ state }, { state }]), state);
  }
});

const f = capabilityFixture();
const head = f.project.head;
function map(patch: object) {
  return capabilities(dashboard((method, path, body) => {
    if (!path.startsWith("commits/")) return f.api(method, path, body);
    const run = {
      head_sha: head, app: { slug: "github-actions" }, name: "check", status: "completed", conclusion: "success",
      completed_at: "2026-12-22T02:18:00Z", ...patch,
    };
    return { total_count: 1, check_runs: [run] };
  }, now, f.project)).body;
}

test("生成した commit の成功だけを緑にする。失敗や結果待ちでも状態とファイルは残す", () => {
  const success = map({});
  assert.ok(success.includes("main " + head.slice(0, 7) + " ・ 検査成功 ・ 2026-12-22 11:18 JST"));
  assert.match(success, /all-any cap-cell passed"><span><b>3 件中 2 件<\/b> <small>確かめ済み/);
  assert.match(success, /badge passed">確かめ済み/);
  for (const patch of [{ conclusion: "failure" }, { status: "in_progress" }, { head_sha: "a".repeat(40) }]) {
    const page = map(patch);
    assert.doesNotMatch(page, /確かめ済み|\bpassed\b/);
    const failed = patch.conclusion === "failure";
    assert.ok(page.includes(failed ? "テストあり・main の検査が失敗" : "テストあり・結果待ち"));
    assert.ok(page.includes(failed ? "all-any cap-cell failed" : "all-any cap-cell waiting"));
    assert.ok(page.includes(failed ? "badge failed" : "badge waiting"));
    assert.match(page, /acceptance\/REQ-2cmn\.mixed-change\.test\.ts<\/code> <code>rules\/REQ-2cmn\.mixed-change\.rq/);
    assert.match(page, /badge pending">実装待ち[^]*rules\/REQ-f8py\.unverified\.rq/);
  }
});

test("推定の印を出し、表にない REQ も 1 件ずつ、エスケープした文とともに表示する", () => {
  const page = map({});
  assert.match(page, /入口と分類は推定/);
  assert.match(page, /<th scope="row">割り当てなし<\/th><td colspan="5">/);
  assert.match(page, /割り当てのない例 &lt;script&gt; &amp; &quot;引用&quot;/);
  assert.doesNotMatch(page, /<script/);
  const ids = [...page.matchAll(/<b>(REQ-\w+)<\/b>/g)].map(m => m[1]);
  assert.deepEqual(ids.sort(), f.project.requirements.map(r => r.id).sort());
  const stateOf = (state: Requirement["state"]) => f.project.requirements.filter(r => r.state === state).length;
  assert.deepEqual([stateOf("tested"), stateOf("pending"), stateOf("manual"), stateOf("untested"), stateOf("planned")],
    [2, 1, 2, 2, 1]);
});
