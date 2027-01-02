// SPEC-92k8：whyline route --text は、JSON の代わりに、区分の名前と理由のすべてを人が読む文で出す。
import assert from "node:assert/strict";
import { test } from "node:test";
import { CANNOT_EVALUATE } from "../src/kernel/evaluability.ts";
import type { Edits } from "../test-support/commit.ts";
import { route } from "./route.ts";

const NAMES = ["差分を読む", "要点を読む", "ずれだけ見る"];
const check = { "rules/x.rq": "2\n", "mise.toml": "# 2\n" };
const contract = { "ledger/more.cue": "package ledger\n" };
const docs = { "docs/note.md": "2\n" };

test("--text を付けると、区分の名前 1 つと、JSON にある理由のすべてを文で出す", async () => {
  await Promise.all([
    shows("差分を読む", check),
    shows("要点を読む", contract),
    shows("ずれだけ見る", docs),
  ]);
});

test("--text は --base と一緒に使える。比較元のコミットが見つからなければ、何も出さずに「評価できない」で終わる", async () => {
  await shows("ずれだけ見る", [check, docs], "--base", "HEAD^");

  for (const args of [["--text", "--base", "no-such-ref"], ["--base", "no-such-ref", "--text"]]) {
    const missing = await route(docs, ...args);
    assert.equal(missing.status, CANNOT_EVALUATE);
    assert.deepEqual(missing.lines, []);
    assert.match(missing.stderr, /no-such-ref/);
  }
});

async function shows(name: string, edits: Edits | Edits[], ...args: string[]): Promise<void> {
  const [text, json] = await Promise.all([route(edits, "--text", ...args), route(edits, ...args)]);
  assert.equal(text.status, 0, text.stderr);
  const shown = text.lines.join("\n");
  assert.deepEqual(NAMES.filter((other) => shown.includes(other)), [name], shown);
  assert.throws(() => JSON.parse(shown), SyntaxError);

  const { reasons } = JSON.parse(json.lines[0]) as { reasons: string[] };
  assert.ok(reasons.length);
  assert.deepEqual(reasons.filter((reason) => !shown.includes(reason)), [], shown);
}
