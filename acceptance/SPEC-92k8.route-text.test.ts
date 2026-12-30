// SPEC-92k8: `whyline route --text` says the review class and all the reasons in sentences, instead of the JSON.
// One test on purpose: while SPEC-92k8 is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CANNOT_EVALUATE } from "../src/kernel/evaluability.ts";
import { route, type Edits } from "./route.ts";

const NAMES = { "read-all": "全部読む", "read-contract": "要求とテストの差分だけ読む", "auto-merge": "読まずにマージ" };

test("whyline route --text は、区分の名前と理由のすべてを人が読む文で出す", async () => {
  for (const [expected, edits, args] of [
    ["read-all", { "rules/x.rq": "b\n", "mise.toml": "# b\n" }, []],
    ["read-contract", { "ledger/more.cue": "package ledger\n" }, []],
    ["auto-merge", { "src/a.ts": "b\n" }, []],
    // Only the first commit touches the check side, so the class depends on --base.
    ["auto-merge", [{ "rules/x.rq": "b\n" }, { "src/a.ts": "b\n" }], ["--base", "HEAD^"]],
  ] as [keyof typeof NAMES, Edits | Edits[], string[]][]) {
    const [text, json] = await Promise.all([route(edits, "--text", ...args), route(edits, ...args)]);
    assert.equal(text.status, 0, text.stderr);
    const shown = text.lines.join("\n");
    assert.deepEqual(Object.values(NAMES).filter((name) => shown.includes(name)), [NAMES[expected]], shown);
    assert.throws(() => JSON.parse(shown), SyntaxError);

    assert.equal(json.lines.length, 1, "without --text the output stays one JSON line");
    const output = JSON.parse(json.lines[0]) as { route: string; reasons: string[] };
    assert.equal(output.route, expected);
    assert.deepEqual(output.reasons.filter((reason) => !shown.includes(reason)), [], shown);
  }

  for (const args of [["--text", "--base", "no-such-ref"], ["--base", "no-such-ref", "--text"]]) {
    const missing = await route({ "src/a.ts": "b\n" }, ...args);
    assert.equal(missing.status, CANNOT_EVALUATE);
    assert.deepEqual(missing.lines, []);
    assert.match(missing.stderr, /no-such-ref/);
  }
});
