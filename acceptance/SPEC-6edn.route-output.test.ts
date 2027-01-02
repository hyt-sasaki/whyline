// SPEC-6edn：whyline route は、区分、理由、読み方ごとのパスを JSON 1 行で出す。比較元のコミットは --base で選べる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { CANNOT_EVALUATE } from "../src/kernel/evaluability.ts";
import type { Edits } from "../test-support/commit.ts";
import { route, routeBehind } from "./route.ts";
import type { Run } from "../test-support/run.ts";

const check = { "rules/x.rq": "2\n" };
const docs = { "docs/note.md": "2\n" };

test("区分は route、理由は reasons、読み方ごとのパスは reads に入れて、JSON 1 行で出す", async () => {
  const run = await route({
    "docs/b.md": "2\n",
    "docs/a.md": "2\n",
    "ledger/more.cue": "package ledger\n",
    ...check,
  });

  const { route: name, reasons, reads } = output(run);
  assert.equal(name, "diff");
  assert.deepEqual(reads, { diff: ["rules/x.rq"], summary: ["ledger/more.cue"], drift: ["docs/a.md", "docs/b.md"] });
  assert.ok(reasons.some((text) => text.includes("rules/x.rq")), `理由に、区分のもとのパスがない: ${run.lines[0]}`);
});

test("--base を付けると、そのコミットからの差分だけで区分を決める", async () => {
  const commits: Edits[] = [check, docs];

  const [all, last] = await Promise.all([route(commits), route(commits, "--base", "HEAD^")]);

  assert.equal(output(all).route, "diff");
  assert.equal(output(last).route, "drift");
});

test("ブランチを作ったあとに main に入った変更は、差分に数えない", async () => {
  const behind = await routeBehind(check, docs);

  assert.deepEqual(output(behind).reads, { diff: [], summary: [], drift: ["docs/note.md"] });
});

test("--base のコミットが見つからなければ、何も出さずに「評価できない」で終わる。見つかれば区分を出す", async () => {
  const [missing, found] = await Promise.all([route(docs, "--base", "no-such-ref"), route(docs, "--base", "HEAD^")]);

  assert.equal(missing.status, CANNOT_EVALUATE);
  assert.deepEqual(missing.lines, []);
  assert.match(missing.stderr, /no-such-ref/);
  assert.equal(output(found).route, "drift");
});

function output(run: Run) {
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.lines.length, 1, run.lines.join("\n"));
  return JSON.parse(run.lines[0]) as { route: string; reasons: string[]; reads: Record<string, string[]> };
}
