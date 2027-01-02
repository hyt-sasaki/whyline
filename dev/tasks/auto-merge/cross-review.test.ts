import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { array, readYaml, record } from "../../../.github/workflows/required-checks.ts";
import { aiEmail, reviewBot } from "../../modules/merge/public.ts";
import type { Api } from "../../modules/github/api.ts";
import type { ChangedFile } from "../../modules/github/responses.ts";
import { crossReview, diffContent, publish } from "./cross-review.ts";

const id = (letter: string) => letter.repeat(40);
const [before, after] = [id("a"), id("b")];
const file = (patch: string | undefined, more: Partial<ChangedFile> = {}): ChangedFile =>
  ({ filename: "src/a.ts", status: "modified", sha: id("1"), additions: 1, deletions: 1, patch, ...more });
const change = file("@@ -10,2 +10,2 @@ function f() {\n-old\n+new\n same");

// before までレビューしたあと、after を push した PR。files には、main と比べたそれぞれの差分を入れる。
function pull(author = aiEmail) {
  const commit = (sha: string, ...parents: string[]) => ({ sha, parents: parents.map((parent) => ({ sha: parent })), commit: { author: { email: author } } });
  const state = {
    pr: { state: "open", head: { sha: after }, base: { ref: "main" }, commits: 2 },
    commits: [commit(before, id("e")), commit(after, before, id("f"))],
    reviews: [] as object[],
    comments: [] as object[],
    files: { [before]: [change], [after]: [change] } as Record<string, ChangedFile[]>,
    statuses: [] as unknown[],
  };
  const api: Api = (method, path, body) => {
    if (method === "POST") return state.statuses.push([path, body]);
    const at = path.split("?")[0];
    const compared = /^compare\/main\.\.\.(\w+)$/.exec(at)?.[1];
    if (compared) {
      if (!state.files[compared]) throw new Error("HTTP 404");
      return { files: state.files[compared] };
    }
    const answers: Record<string, unknown> = {
      "pulls/7": structuredClone(state.pr), "pulls/7/commits": state.commits, "pulls/7/reviews": state.reviews, "issues/7/comments": state.comments,
    };
    assert.ok(at in answers, path);
    return answers[at];
  };
  return { api, state, missing: () => crossReview(api, 7).missing.join(" ") };
}

const bot = { login: reviewBot };
const receipt = (sha: string) => ({ user: bot, body: `<!-- codex-review-receipt:v1 -->\n\n**Reviewed commit:** \`${sha.slice(0, 10)}\`\n` });
const summary = (commit_sha: string, status = "completed") =>
  ({ user: bot, body: `<!-- x -->\n<!-- codex-review-state:v1 ${JSON.stringify({ code_review: { status, commit_sha } })} -->\n` });
const inspected = (commit_id: string | null, more = {}) =>
  ({ user: { login: "hyt-sasaki" }, state: "COMMENTED", body: "検査の担当のレビュー（2 回目）\n", commit_id, ...more });

// 同じレビューを、別の AI と検査の担当のそれぞれが書いた場合で確かめる。
const ways: [string, string | undefined, (s: ReturnType<typeof pull>["state"], sha: string) => void][] = [
  ["別の AI の見終えた記録", aiEmail, (s, sha) => s.comments.push(receipt(sha))],
  ["別の AI の指摘つきのレビュー", aiEmail, (s, sha) => s.reviews.push({ ...receipt(sha), state: "COMMENTED", commit_id: after })],
  ["別の AI のまとめ", aiEmail, (s, sha) => s.comments.push(summary(sha))],
  ["検査の担当のレビュー", "t@example.invalid", (s, sha) => s.reviews.push(inspected(sha))],
];
for (const [name, author, add] of ways) {
  test(`${name}は、いまの head か、main を取り込む前で差分が同じコミットのものだけを数える`, () => {
    const { state, missing } = pull(author);
    const moved = file("@@ -99,2 +120,2 @@ function f() {\n-old\n+new\n same");
    assert.match(missing(), /のレビューはなし。/);
    add(state, before);
    state.files[after] = [moved];
    assert.equal(missing(), "", "main を取り込んだだけ");
    state.commits[1].parents.pop();
    state.files[after] = [change];
    assert.notEqual(missing(), "", "差分がまったく同じでも、ふつうのコミットがある");
    state.commits[1].parents.push({ sha: id("f") });
    state.files[after] = [file("@@ -10,2 +10,2 @@ function f() {\n-old\n+fixed\n same")];
    assert.match(missing(), /^.+の担当のレビューは aaaaaaa まで。.*(?:@codex review|「検査の担当のレビュー」)/, "競合を直した");
    state.files[after] = [moved, file("+x", { filename: "src/b.ts" })];
    assert.notEqual(missing(), "", "中身を足した");
    delete state.files[after];
    assert.notEqual(missing(), "", "いまの差分を読めない");
    delete state.files[before];
    assert.notEqual(missing(), "", "どちらの差分も読めない");
    add(state, after);
    assert.equal(missing(), "", "レビューし直した");
  });
}

test("差分を比べるのは、レビューしたコミットより前になく、マージでもないコミットがないときだけ", () => {
  const { state, missing } = pull();
  const other = (sha: string, parent: string) => ({ ...state.commits[0], sha, parents: [{ sha: parent }] });
  state.comments.push(summary(before));
  state.pr.commits = 3;
  state.commits = [other(id("d"), id("e")), other(before, id("d")), state.commits[1]];
  assert.equal(missing(), "", "レビューしたコミットより前");
  state.commits[1] = other(before, id("e"));
  state.commits[2].parents[1].sha = id("d");
  assert.notEqual(missing(), "", "あとから取り込んだ、別のブランチのコミット");
});

test("レビューしたコミットの差分を読めないか、コミットがなければ数えない", () => {
  const { state, missing } = pull();
  state.comments.push(summary(id("c")));
  assert.match(missing(), /ccccccc まで/);
  state.comments = [receipt(id("c"))];
  assert.match(missing(), /レビューはなし/);
});

test("終わっていない、読めない、ほかの人の、取り消したレビューは数えない", () => {
  const { state, missing } = pull();
  state.comments.push(summary(after, "failed"), { user: bot, body: "<!-- codex-review-state:v1 {broken -->" },
    { ...receipt(after), user: { login: "other" } }, { ...summary(after), user: null }, { user: bot, body: null });
  assert.match(missing(), /レビューはなし/);
  const inspector = pull("t@example.invalid");
  inspector.state.reviews.push(inspected(after, { state: "DISMISSED" }), inspected(after, { user: { login: "other" } }),
    inspected(after, { body: "前の「検査の担当のレビュー」への返信" }), inspected(null), inspected(after, { body: null }));
  assert.match(inspector.missing(), /レビューはなし/);
});

test("main を取り込んだコミットの著者は、要るレビューを決めるときに数えない", () => {
  const { state, missing } = pull();
  state.commits[1].commit.author.email = "t@example.invalid";
  state.comments.push(summary(after));
  assert.equal(missing(), "");
});

test("両方の著者がいれば両方のレビューが要り、足りない分を GitHub の上限の 140 文字までで書く", () => {
  const { api, state, missing } = pull();
  state.commits[0].commit.author.email = "t@example.invalid";
  state.commits[0].parents = [{ sha: id("d") }];
  state.commits.unshift({ ...state.commits[0], sha: id("d"), parents: [{ sha: id("e") }], commit: { author: { email: aiEmail } } });
  state.pr.commits = 3;
  state.reviews.push(inspected(before));
  state.comments.push(summary(before));
  state.files[after] = [];
  assert.match(missing(), /実装の担当のレビューは aaaaaaa まで.*検査の担当のレビューは aaaaaaa まで/);
  const run = "https://github.com/hyt-sasaki/whyline/actions/runs/1";
  const description = publish(7, run, api);
  assert.ok(description.length <= 140, String(description.length));
  assert.deepEqual(state.statuses, [["statuses/" + after, { context: "cross-review", state: "failure", description, target_url: run }]]);
  state.files[after] = [change];
  publish(7, run, api);
  assert.equal((state.statuses[1] as [string, { state: string }])[1].state, "success");
});

test("コミットの一覧が欠けていれば失敗し、閉じた PR と、途中で push された PR には書かない", () => {
  const { api, state } = pull();
  state.pr.commits = 3;
  assert.throws(() => crossReview(api, 7), /コミット一覧を確定できません/);
  state.pr.commits = 2;
  let reads = 0;
  publish(7, "run", (method, path, body) => {
    if (path === "pulls/7" && ++reads === 2) return { ...state.pr, head: { sha: before } };
    return api(method, path, body);
  });
  assert.equal(reads, 2);
  state.pr.state = "closed";
  publish(7, "run", api);
  assert.deepEqual(state.statuses, []);
});

test("中身が返らないファイルは ID で比べ、300 件以上の差分は同じとみなさない", () => {
  const binary = (sha: string) => diffContent([file(undefined, { sha })]);
  assert.equal(binary(id("1")), binary(id("1")));
  assert.notEqual(binary(id("1")), binary(id("2")));
  assert.equal(diffContent([{ ...change, sha: id("2") }]), diffContent([change]), "main の変更でファイル全体は変わっても、差分は同じ");
  assert.notEqual(diffContent([{ ...change, filename: "src/b.ts" }]), diffContent([change]));
  assert.notEqual(diffContent([{ ...change, patch: change.patch + "\n+@@ -1 +1 @@" }]), diffContent([{ ...change, patch: change.patch + "\n+@@ -2 +1 @@" }]));
  const twice = (line: number) => diffContent([file(`@@ -${line} +${line} @@\n+x\n@@ -${line + 9} +${line + 10} @@\n+y`)]);
  assert.equal(twice(1), twice(5), "離れた 2 か所の行番号がずれた");
  const { state, missing } = pull();
  state.comments.push(summary(before));
  state.files = { [before]: Array.from({ length: 300 }, () => change), [after]: Array.from({ length: 300 }, () => change) };
  assert.notEqual(missing(), "");
});

test("ワークフローは main のコードだけを取り出し、PR の番号と実行の URL を渡して判定を呼ぶ", () => {
  const path = join(import.meta.dirname, "../../../.github/workflows/cross-review.yml");
  const workflow = readYaml(path, "cross-review.yml");
  assert.deepEqual(workflow.permissions, { contents: "read", "pull-requests": "read", issues: "read", statuses: "write" });
  const [checkout, judge, ...others] = array(record(record(workflow.jobs, "jobs")["publish-status"], "job").steps, "steps")
    .map((step) => record(step, "step"));
  assert.deepEqual(others, []);
  assert.match(String(checkout.uses), /^actions\/checkout@[0-9a-f]{40}$/);
  assert.deepEqual(checkout.with, { ref: "refs/heads/main", "persist-credentials": false });
  assert.match(String(record(judge.with, "with").script), /^const \{ publish \} = await import\(`\$\{process\.env\.GITHUB_WORKSPACE\}\/dev\/tasks\/auto-merge\/cross-review\.ts`\);/);
});
