import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { readAssignments, tableFile } from "./assignments.ts";
import { generate } from "./dashboard.ts";
import { dashboard } from "./data.ts";
import { burnupFixture, burnupTime } from "./fixture.ts";
import { html } from "./html.ts";
import { progressHistory } from "./progress.ts";

const row = (page: string) => page.match(/data-stage="M1">([^]*?)<\/article>/)![1];
const text = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

test("第 1 親の #85 以降を日本時間で日ごとに数える。追加、廃止、実装待ちへの戻しと手動確認", () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), "dashboard-history-"));
  const git = (time: string, ...args: string[]) => execFileSync("git", args, {
    cwd: dir.path, encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_DATE: "2026-12-01T00:00:00Z", GIT_COMMITTER_DATE: time,
      GIT_AUTHOR_NAME: "test", GIT_COMMITTER_NAME: "test", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_EMAIL: "t@example.invalid" },
  }).trim();
  const write = (path: string, body: string) => {
    const file = join(dir.path, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
  };
  const commit = (time: string, parents: string[], message = "変更") => {
    git(time, "add", "-A");
    return git(time, "commit-tree", git(time, "write-tree"), ...parents.flatMap(id => ["-p", id]), "-m", message);
  };
  git("", "init", "-q");
  write("ledger/schema.cue", "package ledger\npending: {}\n");
  write("dev/dashboard/entries.cue", "読んではいけない過去の表");
  write(tableFile, "package ledger\ncapabilityMap: {");
  write("acceptance/sub/a.test.ts", "throw new Error('実行しない');");
  write("rules/a.duplicate.rq", "");
  write("rules/sub/b.ignored.rq", "");
  write("rules/c.rq", "");
  const set = (...ids: string[]) => write("ledger/specs.cue", `package ledger
    nodes: goal: {kind: "Goal", status: "active", confirmed: ["m"]}
    ${ids.map(id => `nodes: ${id}: {kind: "Req", statement: "例", goal: "goal", verify: "${id === "m" ? "manual" : "test"}"}`).join("\n")}`);
  set("b");
  const root = commit("2026-12-16T01:00:00Z", []);
  const branch = commit("2026-12-17T01:00:00Z", [root]);
  set("a", "b");
  write("ledger/groups.cue", 'package ledger\nnodes: heading: {kind: "Spec", reqs: ["a", "b"]}');
  const start = commit("2026-12-18T01:00:00Z", [root, branch], "Merge pull request #85 from example/change");
  set("a", "b", "c");
  const morning = commit("2026-12-19T00:00:00Z", [start]);
  set("a", "b", "c", "m");
  const evening = commit("2026-12-19T14:59:59Z", [morning]);
  set("a", "c", "m");
  const removed = commit("2026-12-19T15:00:00Z", [evening]);
  const side = commit("2026-12-22T01:00:00Z", [removed]);
  write("ledger/pending/a.cue", "package ledger\npending: a: true");
  const waiting = commit("2026-12-21T00:00:00Z", [removed]);
  write("ledger/specs.cue", "package ledger\nnodes: {");
  const broken = commit("2026-12-23T01:00:00Z", [waiting, side]);
  set();
  const empty = commit("2026-12-24T01:00:00Z", [broken]);
  set("c", "m");
  write("ledger/groups.cue", `package ledger
    nodes: heading: {kind: "Group", reqs: ["c", "m"]}
    nodes: s: {kind: "Spec", goal: "goal", statement: "共有", verify: "rule", serves: ["c", "m"]}`);
  const linked = commit("2026-12-25T01:00:00Z", [empty]);
  write("rules/s.rq", "");
  const checked = commit("2026-12-26T01:00:00Z", [linked]);
  const head = commit("2026-12-26T15:00:00Z", [checked]);
  const assignments = readAssignments();
  const history = progressHistory(head, assignments, dir.path);
  assert.equal(history.date, "2026-12-27");
  assert.deepEqual(history.past.map(p => [p.date, p.goals?.get("goal") ?? null]), [
    ["2026-12-18", { counted: 1, reqTotal: 2 }], ["2026-12-19", { counted: 3, reqTotal: 4 }],
    ["2026-12-20", { counted: 3, reqTotal: 3 }], ["2026-12-21", { counted: 2, reqTotal: 3 }],
    ["2026-12-23", null], ["2026-12-24", { counted: 0, reqTotal: 0 }],
    ["2026-12-25", { counted: 0, reqTotal: 2 }], ["2026-12-26", { counted: 2, reqTotal: 2 }],
  ]);
  assert.equal(history.past[4].goals, null);
  assert.deepEqual(progressHistory(branch, assignments, dir.path), { date: "2026-12-17", past: [], truncated: true });
});

test("ページの分数が最後の点になる。読めない日を挟む線と帯を分け、数値を比較用 JSON に残さない", () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), "dashboard-burnup-"));
  const f = burnupFixture();
  generate(dir.path, f.api, burnupTime, null, f.project);
  const page = readFileSync(join(dir.path, "index.html"), "utf8");
  const m1 = row(page);
  assert.match(m1, /rm-track[^]*rm-delta[^]*<\/summary>\s*<figure class="burnup">[^]*<\/figure>\s*<div class="rm-drawer">/);
  const [, counted, total] = m1.match(/>(\d+) \/ (\d+) REQ</)!;
  assert.deepEqual([counted, total], ["3", "9"]);
  const titles = [...m1.matchAll(/<title>([^<]+)<\/title>/g)].map(m => text(m[1]));
  assert.equal(titles.at(-1), `2026-12-27 全体 ${total} 確かめ済み ${counted} 残り 6`);
  assert.ok(titles.slice(0, -1).every(t => t.includes("合否は未確認")));
  assert.equal(titles.length, 5);
  assert.doesNotMatch(m1, /2026-12-21/);
  assert.equal(m1.match(/<polyline/g)?.length, 4);
  assert.equal(m1.match(/<polygon/g)?.length, 2);
  assert.match(m1, /<\/svg>\s*<figcaption>[^]*1 日分を読めませんでした/);
  assert.match(m1, /class="deadline"[^]*期日 [0-9]{2}\/[0-9]{2}[^]*<line/);
  assert.match(text(m1), /7 日間 確かめ済み \+1 全体 −2 残り −3/);
  assert.match(text(page), /第 1 親.*日本時間.*当時の check の結果は調べていません/);
  assert.deepEqual(readdirSync(dir.path).sort(), ["index.html", "state.json"]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dir.path, "state.json"), "utf8"))),
    ["version", "generatedAt", "closed", "merged", "ready"]);
});

test("7 日前の点だけで増減を求め、点がない日や読めない日には近くの値を使わない", () => {
  const f = burnupFixture();
  const d = dashboard(f.api, burnupTime, f.project);
  const then = d.history.past[1];
  then.goals!.set("GOAL-9bj3", { counted: 4, reqTotal: 9 });
  assert.match(text(row(html(d, null))), /7 日間 確かめ済み −1 全体 0 残り \+1/);
  then.goals = null;
  const missing = row(html(d, null));
  assert.doesNotMatch(missing, /rm-delta/);
  assert.match(missing, /2 日分を読めませんでした/);
  d.history.past.splice(1, 1);
  assert.doesNotMatch(row(html(d, null)), /rm-delta/);
});

test("期日がある進行中の行だけを Issue がなくても開ける。check が成功していなければ合否を区別する", () => {
  const f = burnupFixture();
  for (const issue of f.issues) if (issue.milestone?.number === 1) issue.milestone = null;
  const d = dashboard(f.api, burnupTime, f.project);
  const [m1, m2] = d.board.stages;
  assert.equal(m1.total, 0);
  for (const status of ["失敗", "実行中", "結果待ち", "取得不可"] as const) {
    d.check.status = status;
    const first = row(html(d, null));
    assert.match(first, /<details><summary[^]*推移を見る[^]*<figure class="burnup">/);
    assert.match(text(first), /7 日間 合否は未確認 \+1.*3 \/ 9 REQ.*全体 9 合否は未確認 3 残り 6/);
    assert.doesNotMatch(first, /確かめ済み|rm-drawer/);
  }
  m2.due = m1.due;
  m1.goal.status = "done";
  assert.doesNotMatch(html(d, null), /<figure class="burnup"|class="rm-delta"/);
  m2.goal.status = "active";
  assert.match(html(d, null), /data-stage="M2"[^]*<figure class="burnup"/);
  assert.doesNotMatch(html(d, null), /M2〜M6 の期日は未定です/);
  m2.due = "未定";
  assert.doesNotMatch(html(d, null), /<figure class="burnup"/);
});

test("履歴が浅いときは最新の点と理由だけを示す。期日当日も 0 件を描ける", () => {
  const f = burnupFixture();
  const d = dashboard(f.api, burnupTime, f.project);
  d.history = { date: d.board.stages[0].due, past: [], truncated: true };
  d.board.stages[0].counted = d.board.stages[0].reqTotal = 0;
  const first = row(html(d, null));
  assert.match(first, /#85 のマージまで履歴をたどれない/);
  assert.match(text(first), /全体 0 確かめ済み 0 残り 0/);
  assert.equal(first.match(/<circle/g)?.length, 2);
  assert.doesNotMatch(first, /NaN|Infinity|rm-delta|<polyline|<polygon/);
});
