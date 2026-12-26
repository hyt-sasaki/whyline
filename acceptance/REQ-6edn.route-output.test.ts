// REQ-6edn: `whyline route` prints one JSON line with the review class and the reasons, and takes --base.
// One test on purpose: while REQ-6edn is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CANNOT_EVALUATE } from "../src/kernel/evaluability.ts";
import { lines, route } from "./route.ts";

test("whyline route は、区分と理由を JSON 1 行で出し、終了コード 0 で終わる", async () => {
  for (const [expected, reason, edits] of [
    ["read-all", "rules/x.rq", { "rules/x.rq": "b\n", "src/a.ts": "b\n" }],
    ["read-contract", "ledger/more.cue", { "ledger/more.cue": "package ledger\n" }],
    ["read-contract", "401", { "src/new.ts": lines(401) }],
    ["auto-merge", "", { "src/a.ts": "b\n" }],
  ] as const) {
    const run = await route(edits);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.lines.length, 1, run.lines.join("\n"));
    const output = JSON.parse(run.lines[0]) as { route: string; reasons: string[] };
    assert.deepEqual(Object.keys(output), ["route", "reasons"]);
    assert.equal(output.route, expected);
    assert.ok(output.reasons.length > 0, "理由がありません");
    assert.ok(output.reasons.some((text) => text.includes(reason)), output.reasons.join("\n"));
  }

  const same = await route({ "rules/x.rq": "b\n" }, "--base", "HEAD^");
  assert.equal(JSON.parse(same.lines[0]).route, "read-all");
  const missing = await route({ "src/a.ts": "b\n" }, "--base", "no-such-ref");
  assert.equal(missing.status, CANNOT_EVALUATE);
  assert.deepEqual(missing.lines, []);
  assert.match(missing.stderr, /no-such-ref/);
});
