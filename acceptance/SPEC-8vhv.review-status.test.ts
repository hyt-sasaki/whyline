// REQ-w3ny: every commit of a PR gets the review class and its reason as a commit status, and the PR gets a label.
// The command is `node dev/merge/review-route.ts <PR number> <commit> <file with the output of whyline route>`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fakeGitHub } from "../dev/github/fake-github.ts";
import { route, type Edits } from "./route.ts";
import { KIT } from "./run.ts";

const COMMIT = "a".repeat(40);
const NEWER = "b".repeat(40);
const NUMBER = 7;
// 読み方ごとの、区分とその名前。後ろの古い名前は、#640 の 3 本目で whyline route が出さなくなり、4 本目で消す。
const TITLES: Record<"diff" | "summary" | "drift", Record<string, string>> = {
  diff: { diff: "差分を読む", "read-all": "全部読む" },
  summary: { summary: "要点を読む", "read-contract": "要求とテストの差分だけ読む" },
  drift: { drift: "ずれだけ見る", "auto-merge": "読まずにマージ" },
};

/** Publish what `whyline route` printed for COMMIT, and return what is left on the PR. */
function publish(t: TestContext, output: string, labels: string[], head = COMMIT) {
  const github = fakeGitHub(t, { number: NUMBER, head, labels, statuses: [] });
  const file = join(github.bin, "route.json");
  writeFileSync(file, output);
  const run = spawnSync(process.execPath, [join(KIT, "dev/merge/review-route.ts"), String(NUMBER), COMMIT, file], {
    cwd: KIT, encoding: "utf8", timeout: 60_000,
    env: { ...process.env, PATH: [github.bin, process.env.PATH].join(delimiter) },
  });
  const { labels: left, statuses } = github.read();
  assert.equal(statuses.length, 1, `コミットステータスは 1 つだけ書く\n${run.stderr}`);
  const [{ sha, context, state, description }] = statuses;
  assert.deepEqual({ sha, context }, { sha: COMMIT, context: "review-route" });
  return { state, description, labels: left.sort() };
}

test("PR のコミットに区分と理由のステータスが付き、PR のラベルは今のコミットの区分 1 つになる", async (t) => {
  const long = `rules/${"x".repeat(180)}.rq`;
  // The last column is the labels before the run: the label of an earlier commit goes away, the same label stays,
  // and labels that people added are not touched.
  const cases: [keyof typeof TITLES, string | undefined, Edits, string[]][] = [
    ["diff", "rules/x.rq", { "rules/x.rq": "b\n", "src/a.ts": "b\n" }, ["bug"]],
    // The reason alone is over GitHub's limit of 140 characters.
    ["diff", "rules/xxx", { [long]: "b\n" }, ["review:read-all", "bug"]],
    ["summary", "ledger/more.cue", { "ledger/more.cue": "package ledger\n" },
      ["bug", "review:auto-merge"]],
    // 理由の文は区分の名前と一緒に変わるので、whyline route が出したものと比べる。
    ["drift", undefined, { "src/a.ts": "b\n" }, ["review:read-all", "bug", "review:read-contract"]],
  ];
  for (const [mode, reason, edits, before] of cases) {
    const [output] = (await route(edits)).lines;
    const { route: name, reasons } = JSON.parse(output) as { route: string; reasons: string[] };
    const title = TITLES[mode][name];
    assert.ok(title, `${mode} の区分にならない: ${output}`);
    const pr = publish(t, output, before);
    assert.equal(pr.state, "success");
    assert.ok(pr.description.includes(title), `説明に区分「${title}」がない: ${pr.description}`);
    const expected = reason ?? reasons[0];
    assert.ok(expected && pr.description.includes(expected), `説明に理由「${expected}」がない: ${pr.description}`);
    assert.deepEqual(pr.labels, ["bug", `review:${name}`]);
  }

  // With no class to show, an old label must not keep saying that nobody has to read the PR.
  for (const output of ["", "{}\n", `{"route":"merge-now","reasons":["x"]}\n`]) {
    const pr = publish(t, output, ["bug", "review:auto-merge"]);
    assert.equal(pr.state, "error", JSON.stringify(output));
    assert.deepEqual(pr.labels, ["bug"], JSON.stringify(output));
  }

  // The label belongs to the newest commit. A run for an older one leaves it alone.
  const [output] = (await route({ "src/a.ts": "b\n" })).lines;
  for (const old of [output, ""]) {
    assert.deepEqual(publish(t, old, ["bug", "review:read-all"], NEWER).labels, ["bug", "review:read-all"]);
  }
});
