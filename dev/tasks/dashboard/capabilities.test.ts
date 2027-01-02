import assert from "node:assert/strict";
import { test } from "node:test";
import { capabilities, cellState } from "./capabilities.ts";
import { dashboard } from "./data.ts";
import { capabilityFixture, now } from "./fixture.ts";
import type { Requirement } from "./progress.ts";

test("マスは未テスト、実装待ち、手動確認、テストか規則あり、人が確かめたの順で、全件が未実装のときだけ未実装", () => {
  const states = ["untested", "pending", "manual", "tested", "confirmed", "planned"] as const;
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
    const run = { ...f.checkRun, head_sha: head, ...patch };
    return { total_count: 1, check_runs: [run] };
  }, now, f.project)).body;
}

test("生成した commit の検査が成功したときだけテストと規則を緑にし、人が確かめた要件は常に緑にする", () => {
  const success = map({});
  assert.ok(success.includes("main " + head.slice(0, 7) + " ・ 検査成功 ・ 2026-12-22 11:18 JST"));
  assert.doesNotMatch(success, /合否は未確認/);
  assert.match(success, /all-any cap-cell passed"><span><b>3 件中 2 件<\/b> <small>確かめ済み/);
  assert.match(success, /badge passed">確かめ済み（テストか規則）/);
  assert.match(success, /badge passed">人が確かめた/);
  for (const patch of [{ conclusion: "failure" }, { status: "in_progress" }, { head_sha: "a".repeat(40) }]) {
    const page = map(patch);
    assert.match(page, /テストと規則の合否は未確認/);
    assert.doesNotMatch(page, /確かめ済み|tested cap-cell passed/);
    assert.deepEqual([...page.matchAll(/badge passed">([^<]+)/g)].map(m => m[1]), ["人が確かめた"]);
    assert.match(page, /M1-confirmed cap-cell passed"><span><b>1 件<\/b> 人が確かめた/);
    assert.match(page, /<code>GOAL-9bj3<\/code> の confirmed に記録/);
    const failed = patch.conclusion === "failure";
    assert.ok(page.includes(failed ? "テストか規則あり・main の検査が失敗" : "テストか規則あり・結果待ち"));
    assert.ok(page.includes(failed ? "all-any cap-cell failed" : "all-any cap-cell waiting"));
    assert.ok(page.includes(failed ? "badge failed" : "badge waiting"));
    assert.match(page, /acceptance\/SPEC-2cmn\.mixed-change\.test\.ts<\/code> <code>rules\/SPEC-2cmn\.mixed-change\.rq/);
    assert.match(page, /badge pending">実装待ち[^]*rules\/REQ-f8py\.unverified\.rq/);
  }
});

test("推定の印を出し、表にない REQ も 1 件ずつ、エスケープした文とともに表示する", () => {
  const page = map({});
  assert.match(page, /入口と分類は推定/);
  assert.match(page, /<th scope="row">割り当てなし<\/th><td colspan="5">/);
  assert.match(page, /割り当てのない例 &lt;script&gt; &amp; &quot;引用&quot;/);
  assert.doesNotMatch(page, /<script/);
  const ids = [...page.matchAll(/<b>((?:REQ|SPEC)-\w+)<\/b>/g)].map(m => m[1]);
  assert.deepEqual(ids.sort(), f.project.requirements.map(r => r.id).sort());
  const stateOf = (state: Requirement["state"]) => f.project.requirements.filter(r => r.state === state).length;
  assert.deepEqual([stateOf("tested"), stateOf("confirmed"), stateOf("pending"), stateOf("manual"), stateOf("untested"), stateOf("planned")],
    [2, 1, 2, 3, 2, 2]);
});

test("追加した入口の名前は行と詳細の両方でエスケープする", () => {
  const example = capabilityFixture();
  const { entries, places } = example.project.assignments;
  const entry = "GET /items/<id>";
  entries.set(entry, "api");
  places.set("REQ-zzzz", { id: "REQ-zzzz", entry, condition: "正常系" });
  const page = capabilities(dashboard(example.api, now, example.project)).body;
  assert.match(page, /<th scope="row">GET \/items\/&lt;id&gt;<\/th>/);
  assert.match(page, /<h3>GET \/items\/&lt;id&gt; ・ 正常系<\/h3>/);
});
