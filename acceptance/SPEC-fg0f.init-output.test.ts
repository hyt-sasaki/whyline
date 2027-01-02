// SPEC-fg0f: `whyline init` prints one JSON line with the files it made, the files it left alone, and the next step.
// Which files it places is up to REQ-pap6 and SPEC-n6vc.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { cli, makeRepo } from "../test-support/run.ts";

type Result = { created: string[]; kept: string[]; next_step: string };
function init(repo: string): Result {
  const { status, lines, stderr } = cli(repo, ["init"]);
  assert.equal(status, 0, stderr);
  assert.equal(lines.length, 1, `1 行だけを出す:\n${lines.join("\n")}`);
  const result = JSON.parse(lines[0]) as Result;
  assert.deepEqual(Object.keys(result).sort(), ["created", "kept", "next_step"]);
  return result;
}

test("作ったファイルは created に、すでにあったファイルは kept に並ぶ", () => {
  const mine = "mise.toml";
  const repo = makeRepo({ [mine]: "[tools]\n" });

  const { created, kept } = init(repo);

  assert.deepEqual(kept, [mine]);
  assert.ok(created.includes("ledger/project.cue"), created.join("\n"));
  for (const path of created) assert.ok(existsSync(join(repo, path)), path);
});

test("次にすることに、検査を始めるコマンドを書く", () => {
  assert.match(init(makeRepo({ "README.md": "# product\n" })).next_step, /mise run check/);
});

test("もう一度実行して何も作らなくても、同じ 3 つを出す", () => {
  const repo = makeRepo({ "README.md": "# product\n" });
  const first = init(repo);

  const second = init(repo);

  assert.deepEqual(second.created, []);
  assert.deepEqual(second.kept.toSorted(), first.created.toSorted());
  assert.match(second.next_step, /mise run check/);
});
