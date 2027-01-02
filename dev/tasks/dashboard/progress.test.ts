import assert from "node:assert/strict";
import { test } from "node:test";
import { readAssignments, tableFile } from "./assignments.ts";
import { capabilities } from "./capabilities.ts";
import { dashboard } from "./data.ts";
import { capabilityFixture, fixture, mapFixture, now } from "./fixture.ts";
import { html } from "./html.ts";
import { count, currentProject, mainCheck, remaining, requirements } from "./progress.ts";

const text = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

// 表示例の日付と目的の状態をそろえる。実際に M1 が完了しても同じ例を使う。
function example(f: ReturnType<typeof mapFixture>) {
  const data = dashboard(f.api, now, f.project);
  for (const stage of data.board.stages) {
    stage.goal.status = stage.number === 1 ? "active" : "planned";
    stage.due = stage.number === 1 ? "2026-12-27" : "未定";
  }
  data.board.stages[0].budget = "3 週間";
  return data;
}

test("状態、管理者の対応待ち、7 つの目的、できること地図、くわしく、前提の順に並べ、4 件目から畳む", () => {
  const page = html(example(mapFixture()));
  assert.match(page, /content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"/);
  assert.doesNotMatch(page, /<script|<details[^>]*\sopen\b/);
  const body = page.slice(page.indexOf("<body>"));
  assert.match(body, /class="top-strip"[^]*id="requests"[^]*id="roadmap"[^]*id="capabilities"[^]*できること地図[^]*id="deep"[^]*id="premises"/);
  assert.match(text(body), /M1 進行中 動く：init \/ check \/ query \/ test main check 成功 11:18/);
  const section = body.match(/<section id="requests">([^]*?)<\/section>/)![1];
  assert.match(text(section), /^管理者の対応待ち 4 件 マージ 2・判断 2 /);
  const [shown, rest] = section.split('<details class="more">');
  const links = (s: string) => [...s.matchAll(/href="[^"]+\/(issues|pull)\/(\d+)"/g)].map(m => m.slice(1));
  assert.deepEqual(links(shown), [["pull", "101"], ["pull", "102"], ["issues", "60"]]);
  assert.match(text(shown), /マージ：M1。#20 が閉じる（#101）/);
  assert.match(text(rest), /^ほか 1 件/);
  const [more, places] = rest.split('class="places"');
  assert.deepEqual(links(more), [["issues", "63"]]);
  assert.match(text(places), /ほかの開いている PR 検査・レビュー中 1 本 開発の手順をそろえる（#103） .* 作業中 0 本 ほかの作業待ち 0 本$/);
  assert.deepEqual([...body.matchAll(/<details class="deep"[^>]*><summary><b>([^<]+)/g)].map(m => m[1]),
    ["週ごとの開発状況", "適応度関数の推移", "次に始める Issue", "Issue の依存関係", "24 時間の変化"]);
  assert.match(body, /id="weeks"[^]*class="lanes"[^]*id="slices"[^]*id="tree"[^]*id="changes"[^]*ページの前提と数え方/);
});

test("M1〜M6 の進みは REQ、一覧は Issue を数え、期日と今日の線は M1 にだけ置く", () => {
  const f = mapFixture();
  const d = example(f);
  const page = html(d);
  const rows = [...page.matchAll(/data-stage="(M[\d.]+)">([^]*?)<\/article>/g)];
  assert.equal(rows.length, 7);
  assert.match(text(page), /全ゴール（90 REQ） 数字は「確かめ済みの要件（REQ） \/ 全部の要件」、青はその割合です。/);
  const guide = page.match(/<p class="guide">([^]*?)<\/p>/)![1];
  assert.doesNotMatch(guide, /ledger|goals\.cue|after/);
  assert.match(guide, /棒は先に終える目的ほど左にあり、M1 の赤い縦線は今日です。/);
  assert.match(guide, /数字と棒は「確かめ済みの要件（REQ） \/ 全部の要件」です。/);
  assert.match(guide, /M1\.5〜M6 の期日は未定です。/);
  const expected = [
    ["M1", 19, 39, 20, 7, 0], ["M1.5", 0, 2, 0, 0, 38], ["M2", 0, 16, 1, 1, 50], ["M3", 0, 11, 0, 1, 66],
    ["M4", 0, 11, 0, 0, 38], ["M5", 0, 3, 1, 0, 78], ["M6", 0, 8, 1, 0, 38],
  ] as const;
  for (const [index, [number, tested, total, open, closed, start]] of expected.entries()) {
    const [, code, row] = rows[index];
    assert.equal(code, number);
    assert.ok(row.includes(`>${tested} / ${total} REQ<`), code);
    assert.ok(row.includes(`style="left:${start}%;width:`), code);
    assert.ok(row.includes(`class="rm-fill" style="width:${tested / total * 100}%"`), code);
    assert.ok(text(row).includes(open + closed ? `Issue 残り ${open}` : "Issue なし"), code);
    assert.equal(row.includes('<summary class="rm-top">'), open + closed > 0);
    const [first, rest = ""] = row.split('<details class="closed">');
    assert.equal((first.match(/\/issues\/\d+"/g) ?? []).length, open, code);
    assert.equal((rest.match(/\/issues\/\d+"/g) ?? []).length, closed, code);
    assert.equal(rest.length > 0, closed > 0);
    if (index === 0) {
      assert.match(row, /class="rm-now" title="今日 2026-12-22"[^]*期日 12\/27（あと 5 日）/);
    } else {
      assert.doesNotMatch(row, /期日|今日|rm-due|rm-now|\d\d\/\d\d/);
    }
  }
  const extra = { ...f.issues.find(i => i.number === 67)!, number: 69, milestone: { number: 1, title: "M1", due_on: null } };
  f.issues.push(extra);
  const changed = html(example(f));
  assert.match(text(changed), /19 \/ 39 REQ Issue 残り 21/);
  assert.deepEqual(changed.match(/class="rm-fill"[^>]+/g), page.match(/class="rm-fill"[^>]+/g));
  d.board.stages[0].due = "未定";
  assert.doesNotMatch(html(d), /class="rm-now"|class="rm-due"|縦線/);
  d.board.stages[0].due = "2026-12-27";
  d.board.stages[0].budget = "";
  assert.doesNotMatch(html(d), /class="rm-now"|縦線/);
  assert.match(html(d), /棒は先に終える目的ほど左にあります。/);
});

test("スマホで棒を省くのは目的の番号によらず planned の行だけ", () => {
  const d = example(mapFixture());
  d.board.stages[0].goal.status = "done";
  d.board.stages[1].goal.status = "active";
  const planned = [...html(d).matchAll(/class="rm-item planned" data-stage="(M[\d.]+)"/g)];
  assert.deepEqual(planned.map(m => m[1]), ["M2", "M3", "M4", "M5", "M6"]);
});

test("REQ は検査ファイルが複数あっても 1 件、実装待ち・手動確認・ファイルなしは分母だけ", () => {
  const req = { kind: "Req", goal: "M1", statement: "例", verify: "test" } as const;
  const items = {
    a: req, b: { ...req, verify: "rule" }, c: req, d: { ...req, verify: "manual" }, e: req,
    M1: { kind: "Goal", status: "active" },
  } as const;
  const result = requirements({ items, waiting: { c: true } }, [
    "rules/a.one.rq", "acceptance/sub/a.two.test.ts", "rules/b.rq", "rules/c.rq", "rules/d.rq", "rules/M1.rq",
  ], "", readAssignments());
  assert.deepEqual(result.map(r => r.state), ["tested", "tested", "pending", "manual", "untested"]);
  assert.deepEqual(result[0].files, ["acceptance/sub/a.two.test.ts", "rules/a.one.rq"]);
});

test("確かめ済みの要件に未確認の仕様を足すと、分母は変わらず分子だけが 1 減る", () => {
  const f = mapFixture();
  const req = { kind: "Req", goal: "GOAL-9bj3", statement: "要件", verify: "test" } as const;
  const spec = { ...req, kind: "Spec", serves: ["a"] } as const;
  const files = ["acceptance/a.test.ts", "acceptance/b.test.ts", "acceptance/c.test.ts"];
  const before = requirements({ items: { a: req, b: req }, waiting: {} }, files, "", f.project.assignments);
  assert.deepEqual(count(before), { counted: 2, reqTotal: 2 });
  const items = { a: req, b: req, c: spec, d: spec };
  f.project.requirements = requirements({ items, waiting: {} }, files, "", f.project.assignments);
  const d = dashboard(f.api, now, f.project);
  d.board.stages[0].due = "2026-12-27";
  const m1 = html(d).match(/data-stage="M1">([^]*?)<\/article>/)![1];
  assert.equal(d.board.reqTotal, 2);
  assert.match(m1, /class="rm-fill" style="width:50%"/);
  assert.match(m1, />1 \/ 2 REQ</);
  assert.match(text(m1), /全体 2 確かめ済み 1 残り 1/);
  assert.deepEqual(count(requirements({ items, waiting: {} }, [...files, "acceptance/d.test.ts"], "", f.project.assignments)),
    { counted: 2, reqTotal: 2 });
});

test("残りの要件は分母から分子を引いた数だけ並び、文を先に、ID をかっこに入れて理由を示す", () => {
  const f = mapFixture();
  const goal = "GOAL-9bj3";
  const req = (statement: string, verify: "test" | "manual" = "test", goalId = goal) =>
    ({ kind: "Req", goal: goalId, statement, verify } as const);
  const spec = (statement: string, serves: string[], mark?: "undecided" | "may") =>
    ({ ...req(statement), kind: "Spec", serves, mark } as const);
  const items = {
    [goal]: { kind: "Goal", status: "active", confirmed: ["hand"] },
    done: req("終わった要件"), hand: req("人が確かめた要件", "manual"), free: req("自由な仕様だけが残る要件"),
    late: req("印が残る <要件>"), look: req("人が見る要件", "manual"), bare: req("検査のない要件"),
    split: req("仕様で確かめる要件"), both: req("自身も仕様も残る要件", "manual"), other: req("別の目的の要件", "manual", "GOAL-m483"),
    passed: spec("終わった仕様", ["split"]), soon: spec("これから作る仕様", ["split", "both"]),
    open: spec("決まっていない仕様", ["split"], "undecided"), may: spec("自由な仕様", ["split", "free"], "may"),
  } as const;
  const files = ["done", "free", "late", "passed", "open"].map(id => `acceptance/${id}.test.ts`);
  f.project.requirements = requirements({ items, waiting: { late: true, soon: true } }, files, "", f.project.assignments);
  const d = dashboard(f.api, now, f.project);
  const [m1, , m2] = d.board.stages;
  assert.deepEqual([m1.counted, m1.reqTotal], [3, 8]);
  const row = (n: number) => html(d).match(new RegExp(`data-stage="M${n}">([^]*?)</article>`))![1];
  const rest = row(1).split('<details class="rm-rest">')[1];
  assert.match(rest, /&lt;要件&gt;（late）/);
  assert.equal(text(rest), ["残りの要件 5 件",
    "印が残る &lt;要件&gt;（late） 実装待ち",
    "人が見る要件（look） 人の確認待ち",
    "検査のない要件（bare） テストがない",
    "仕様で確かめる要件（split） 終わっていない仕様 2 件 実装待ち これから作る仕様（soon） 未決 決まっていない仕様（open）",
    "自身も仕様も残る要件（both） 人の確認待ち 終わっていない仕様 1 件 実装待ち これから作る仕様（soon）"].join(" "));
  assert.equal(remaining(f.project.requirements, goal).length, m1.reqTotal - m1.counted);
  // 進行中でない目的と、残りが 0 件の目的には出さない。
  assert.ok(m2.counted < m2.reqTotal);
  assert.doesNotMatch(row(2), /残りの要件/);
  m1.goal.status = "done";
  assert.doesNotMatch(row(1), /残りの要件/);
});

test("別の目的にもつながる共有の仕様が未確認なら、両方の要件が未完になる", () => {
  const f = mapFixture();
  const a = { kind: "Req", goal: "GOAL-9bj3", statement: "要件", verify: "test" } as const;
  const b = { ...a, goal: "GOAL-m483" };
  const shared = { ...a, kind: "Spec", serves: ["a", "b"] } as const;
  const items = { a, b, shared, other: { ...shared, serves: ["a"] } };
  const files = ["a.test.ts", "b.test.ts", "shared.test.ts", "other.test.ts"];
  for (const pending of [true, false]) {
    f.project.requirements = requirements({ items, waiting: { shared: pending } }, files, "", f.project.assignments);
    const stages = dashboard(f.api, now, f.project).board.stages;
    assert.deepEqual(stages.filter(s => s.code === "M1" || s.code === "M2").map(s => [s.counted, s.reqTotal]), pending ? [[0, 1], [0, 1]] : [[1, 1], [1, 1]]);
  }
});

test("仕様の確認で足りる要件でも、自身の実装待ちと手動確認は省かない", () => {
  const assignments = readAssignments();
  const a = { kind: "Req", goal: "M1", statement: "要件", verify: "test" } as const;
  const spec = { ...a, kind: "Spec", verify: "rule", serves: ["a"] } as const;
  const files = ["rules/spec.rq"];
  const progress = (confirmed: string[], waiting = {}, paths = files) => {
    const items = { M1: { kind: "Goal", status: "active", confirmed }, a, spec,
      b: { ...a, verify: "manual" }, manual: { ...spec, verify: "manual", serves: ["a", "b"] } } as const;
    return count(requirements({ items, waiting }, paths, "", assignments));
  };
  assert.deepEqual(progress(["b"]), { counted: 0, reqTotal: 2 });
  assert.deepEqual(progress(["manual"]), { counted: 1, reqTotal: 2 });
  assert.deepEqual(progress(["manual", "b"]), { counted: 2, reqTotal: 2 });
  assert.deepEqual(progress(["manual", "b"], { a: true }, [...files, "acceptance/a.test.ts"]), { counted: 1, reqTotal: 2 });
});

test("未接続の仕様は 1 件。未決なら検査があっても未完で、自由はつながりの有無によらず数えない", () => {
  const assignments = readAssignments();
  const a = { kind: "Req", goal: "M1", statement: "例", verify: "test" } as const;
  const spec = { ...a, kind: "Spec" } as const;
  const files = ["a.test.ts", "single.test.ts", "shared.test.ts", "extra.test.ts"];
  for (const mark of ["undecided", "may"] as const) {
    const items = { a, single: spec, shared: { ...spec, mark, serves: ["a"] }, extra: { ...spec, mark } };
    const reqs = requirements({ items, waiting: {} }, files, "", assignments);
    assert.deepEqual(count(reqs), mark === "may" ? { counted: 2, reqTotal: 2 } : { counted: 1, reqTotal: 3 });
    assert.equal(reqs.length, 4, "地図には仕様も残す");
    const waiting = requirements({ items, waiting: { shared: true } }, files, "", assignments);
    assert.deepEqual(count(waiting).counted, 1, "自由でも、作ると決めて実装待ちなら、つながる要件は終わらない");
  }
});

test("どれかの目的に人が確かめた記録がある manual だけを、分数、棒、地図に加える", () => {
  const f = mapFixture();
  const goal = "GOAL-9bj3";
  const manual = { kind: "Req", goal, statement: "例", verify: "manual" } as const;
  const items = {
    [goal]: { kind: "Goal", status: "active", confirmed: ["ok", "ok", "waiting", "noTest", "noRule"] },
    "GOAL-m483": { kind: "Goal", status: "planned", confirmed: ["other"] },
    ok: manual, unchecked: manual, other: manual, waiting: manual,
    noTest: { ...manual, verify: "test" }, noRule: { ...manual, verify: "rule" },
  } as const;
  f.project.requirements = requirements({ items, waiting: { waiting: true } }, ["rules/unchecked.rq"], "", f.project.assignments);
  assert.deepEqual(f.project.requirements.map(r => r.state),
    ["confirmed", "manual", "confirmed", "pending", "untested", "untested"]);
  const page = html(dashboard(f.api, now, f.project));
  const m1 = page.match(/data-stage="M1">([^]*?)<\/article>/)![1];
  assert.ok(m1.includes(">2 / 6 REQ<"));
  assert.ok(m1.includes(`class="rm-fill" style="width:${2 / 6 * 100}%"`));
  assert.match(page, /M1-confirmed cap-cell passed"><span><b>2 件<\/b> 人が確かめた/);
  assert.match(page, /M1-manual cap-cell manual"><span><b>1 件<\/b> 手動確認/);
});

test("印、手動、検査ファイル、目的と入口、未テストの順に決める。サブコマンドも区別する", () => {
  const req = { kind: "Req", goal: "M2", statement: "例", verify: "test" } as const;
  const active = { ...req, goal: "M1" };
  const items = {
    M1: { kind: "Goal", status: "active", confirmed: ["undecided"] }, M2: { kind: "Goal", status: "planned" },
    waiting: { ...req, verify: "manual" }, manual: { ...req, verify: "manual" }, tested: req, planned: req,
    "SPEC-e3mf": active, "SPEC-gw3j": active, "SPEC-pjre": active, other: active,
    undecided: { ...active, verify: "manual", mark: "undecided" },
  } as const;
  const ledger = { items, waiting: { waiting: true } };
  const files = ["waiting.test.ts", "manual.test.ts", "tested.test.ts"];
  const usage = "Usage: whyline init | whyline query impact <ID> | whyline route [--base <ref>]";
  const assignments = readAssignments();
  const result = requirements(ledger, files, usage, assignments);
  assert.deepEqual(result.map(r => r.state), [
    "pending", "manual", "tested", "planned", "untested", "planned", "untested", "untested",
    // 決まっていなければ、前に確かめた記録があっても、もう一度確かめる。
    "manual",
  ]);
  assert.equal(requirements(ledger, files, usage + " | whyline query roadmap", assignments)[5].state, "untested");
});

test("入口の名前にかかわらず、使い方に載っていない cli だけを未実装にする", () => {
  const req = { kind: "Req", goal: "M1", statement: "例", verify: "test" } as const;
  const items = { M1: { kind: "Goal", status: "active" }, a: req, b: req, c: req } as const;
  const assignments = readAssignments();
  for (const [id, entry, type] of [["a", "試作", "cli"], ["b", "whyline 画面", "screen"], ["c", "whyline API", "api"]]) {
    assignments.entries.set(entry, type);
    assignments.places.set(id, { id, entry, condition: "正常系" });
  }
  const result = requirements({ items, waiting: {} }, [], "", assignments);
  assert.deepEqual(result.map(r => r.state), ["planned", "untested", "untested"]);
});

test("定義ファイルと割り当て表の ID が一致し、全要件が地図に 1 回ずつ現れる", () => {
  const check = (defined: Set<string>, placed: Set<string>) => {
    const errors = [
      ...Array.from(placed.difference(defined), id => `定義ファイルにない ID ${id} を ${tableFile} の places から削除してください。`),
      ...Array.from(defined.difference(placed), id => `${id} の入口と条件を ${tableFile} の places に追加してください。`),
    ];
    if (errors.length) assert.fail(errors.join("\n"));
  };
  const p = currentProject();
  check(new Set(p.requirements.map(r => r.id)), new Set(p.assignments.places.keys()));
  const page = capabilities(dashboard(fixture().api, now, { ...mapFixture().project, ...p })).body;
  assert.doesNotMatch(page, /<th scope="row">割り当てなし<\/th>/);
  const shown = [...page.matchAll(/<b>((?:REQ|SPEC)-\w+)<\/b>/g)].map(m => m[1]);
  assert.deepEqual(shown.sort(), p.requirements.map(r => r.id).sort());

  const ids = new Set(["REQ-mvyg"]);
  assert.throws(() => check(new Set(), ids), /定義ファイルにない ID REQ-mvyg を ledger\/entries\.cue の places から削除/);
  assert.throws(() => check(ids, new Set()), /REQ-mvyg の入口と条件を ledger\/entries\.cue の places に追加/);
});

test("main の check は生成対象のコミットに一致する結果だけを表示し、未確認や失敗を成功にしない", () => {
  const f = mapFixture();
  const head = f.project.head;
  const run = {
    head_sha: head, app: { slug: "github-actions" }, name: "check", status: "completed", conclusion: "success",
    started_at: "2026-12-22T02:10:00Z", completed_at: "2026-12-22T02:18:00Z",
  };
  const check = (patch: object) => mainCheck(() => ({ total_count: 1, check_runs: [{ ...run, ...patch }] }), head);
  assert.deepEqual(check({}), { status: "成功", at: Date.parse(run.completed_at) });
  assert.deepEqual(check({ status: "in_progress" }), { status: "実行中", at: Date.parse(run.started_at) });
  for (const patch of [{ head_sha: "a".repeat(40) }, { name: "other" }, { app: { slug: "other" } },
    { conclusion: "cancelled" }, { status: "queued" }]) assert.equal(check(patch).status, "結果待ち");
  assert.equal(check({ conclusion: "failure" }).status, "失敗");
  assert.equal(check({ completed_at: "不正" }).status, "取得不可");
  for (const check_runs of [[run], [run, run]]) {
    assert.equal(mainCheck(() => ({ total_count: 2, check_runs }), head).status, "取得不可");
  }
  const data = dashboard((method, path, input) => {
    if (path.startsWith("commits/")) throw new Error("HTTP 403 公開しない応答");
    return f.api(method, path, input);
  }, now, f.project);
  const page = html(data);
  assert.doesNotMatch(page, /公開しない応答|main check 成功/);
  assert.match(text(page), /main check 取得不可.*テストと規則の合否だけが未確認です。/);
  assert.deepEqual(data.inPlace("管理者の対応待ち").map(p => p.number), [101, 102]);
});

test("main の検査が成功していないときも分数と棒は変えず、テストと規則の合否だけを未確認と書く", () => {
  const mixed = capabilityFixture();
  const example = dashboard(mixed.api, now, mixed.project);
  const success = html(example);
  assert.match(success, /人が確かめた要件も含めます。/);
  assert.match(success, />3 \/ 9 REQ</);
  for (const status of ["失敗", "実行中", "結果待ち", "取得不可"] as const) {
    const rendered = html({ ...example, check: { status, at: null } });
    const guide = rendered.match(/<p class="guide">([^]*?)<\/p>/)![1];
    assert.doesNotMatch(guide, /確かめ済み/);
    assert.match(guide, /数字は「人が確かめた要件と、テストか規則がある要件 \/ 全部の要件」/);
    assert.match(guide, /数字と棒は「人が確かめた要件と、テストか規則がある要件 \/ 全部の要件」/);
    assert.match(guide, /テストと規則の合否だけが未確認です。/);
    assert.match(rendered, />3 \/ 9 REQ</);
    assert.deepEqual(rendered.match(/class="rm-fill"[^>]+/g), success.match(/class="rm-fill"[^>]+/g));
    assert.match(rendered, /badge passed">人が確かめた/);
    assert.doesNotMatch(rendered, /badge passed">確かめ済み/);
  }
});
