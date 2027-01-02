// REQ-w3ny: every commit of a PR gets the review class and its reason as a commit status, and the PR gets a label.
// The command is `node dev/tasks/auto-merge/review-route.ts <PR number> <commit> <file with the output of whyline route>`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fakeGitHub } from "../dev/modules/github/fake-github.ts";
import type { Edits } from "../test-support/commit.ts";
import { route } from "./route.ts";
import { KIT } from "../test-support/run.ts";

const COMMIT = "a".repeat(40);
const NEWER = "b".repeat(40);
const NUMBER = 7;
const TITLES = { diff: "差分を読む", summary: "要点を読む", drift: "ずれだけ見る" };

/** Publish what `whyline route` printed for COMMIT, and return what is left on the PR. */
function publish(t: TestContext, output: string, labels: string[], head = COMMIT) {
  const github = fakeGitHub(t, { number: NUMBER, head, labels, statuses: [] });
  const file = join(github.bin, "route.json");
  writeFileSync(file, output);
  const run = spawnSync(process.execPath, [join(KIT, "dev/tasks/auto-merge/review-route.ts"), String(NUMBER), COMMIT, file], {
    cwd: KIT, encoding: "utf8", timeout: 60_000,
    env: { ...process.env, PATH: [github.bin, process.env.PATH].join(delimiter) },
  });
  const { labels: left, statuses } = github.read();
  assert.equal(statuses.length, 1, `コミットステータスは 1 つだけ書く\n${run.stderr}`);
  const [{ sha, context, state, description }] = statuses;
  assert.deepEqual({ sha, context }, { sha: COMMIT, context: "review-route" });
  return { state, description, labels: left.sort() };
}

test("PR のコミットに区分と理由のステータスが付き、PR の区分のラベルは今のコミットのもの 1 つになり、自動マージの対象でなければ「手動マージ」も付く", async (t) => {
  const long = `rules/${"x".repeat(180)}.rq`;
  // The last column is the labels before the run: the label of an earlier commit goes away, the same label stays,
  // and labels that people added are not touched.
  const cases: [keyof typeof TITLES, string | undefined, Edits, string[]][] = [
    ["diff", "rules/x.rq", { "rules/x.rq": "b\n", "src/a.ts": "b\n" }, ["bug"]],
    // The reason alone is over GitHub's limit of 140 characters.
    ["diff", "rules/xxx", { [long]: "b\n" }, ["review:diff", "bug", "手動マージ"]],
    ["summary", "ledger/more.cue", { "ledger/more.cue": "package ledger\n" },
      ["bug", "review:drift"]],
    // 理由の文は区分の名前と一緒に変わるので、whyline route が出したものと比べる。
    ["drift", undefined, { "src/a.ts": "b\n" }, ["review:diff", "bug", "review:summary", "手動マージ"]],
  ];
  for (const [mode, reason, edits, before] of cases) {
    const [output] = (await route(edits)).lines;
    const { route: name, reasons } = JSON.parse(output) as { route: string; reasons: string[] };
    assert.equal(name, mode, output);
    const title = TITLES[mode];
    const pr = publish(t, output, before);
    assert.equal(pr.state, "success");
    assert.ok(pr.description.includes(title), `説明に区分「${title}」がない: ${pr.description}`);
    const expected = reason ?? reasons[0];
    assert.ok(expected && pr.description.includes(expected), `説明に理由「${expected}」がない: ${pr.description}`);
    assert.deepEqual(pr.labels, ["bug", `review:${name}`, ...(mode === "drift" ? [] : ["手動マージ"])]);
  }

  // With no class to show, an old label must not keep saying that nobody has to read the PR.
  for (const output of ["", "{}\n", `{"route":"merge-now","reasons":["x"]}\n`]) {
    const pr = publish(t, output, ["bug", "review:drift"]);
    assert.equal(pr.state, "error", JSON.stringify(output));
    assert.deepEqual(pr.labels, ["bug", "手動マージ"], JSON.stringify(output));
  }

  // The label belongs to the newest commit. A run for an older one leaves it alone.
  const [output] = (await route({ "src/a.ts": "b\n" })).lines;
  for (const old of [output, ""]) {
    assert.deepEqual(publish(t, old, ["bug", "review:diff"], NEWER).labels, ["bug", "review:diff"]);
  }
});
