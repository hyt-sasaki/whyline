import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Script } from "node:vm";
import { array, readYaml, record, repo } from "./required-checks.ts";
import { isCheckProposal, reviewFields, viewId } from "./review-viewpoints.ts";

const workflow = readYaml(join(import.meta.dirname, "cross-review.yml"), "cross-review");
const job = record(record(workflow.jobs, "jobs")["publish-status"], "publish-status");
const steps = array(job.steps, "steps");
const step = record(steps[0], "step");
const script = String(record(step.with, "with").script);
const publish = new Script(`(async () => {\n${script}\n})()`);
const [owner, name] = repo.split("/");
const bot = "chatgpt-codex-connector[bot]";
const signature = "検査の担当のレビュー";
const directory = ".apm/skills/design-viewpoints/viewpoints/";
const files = readdirSync(join(import.meta.dirname, "../..", directory), { withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => ({ path: directory + entry.name, mode: "100644" }));
const body = (inside = "なし", outside = "なし") =>
  `${signature}（再確認）\n\n## 観点ごと\n${inside}\n\n## 観点の外\n${outside}`;
const signed = (text: string, state = "COMMENTED", login = owner) =>
  ({ user: { login }, state, body: text, id: 12, commit_id: "current" });
const change = (email = "implementation@example.invalid", parents = 1) =>
  ({ commit: { author: { email } }, parents: Array(parents) });
const inspection = change("noreply@anthropic.com");
const request = "- 要修正: 直し方に変更先を書く。";
const inside = request + "\n  観点: VIEW-e6xz";
const outside = "- 要修正: 説明図を載せる。\n  観点: なし";

type Input = {
  reviews?: ReturnType<typeof signed>[];
  comments?: { user: { login: string }; body: string }[];
  commits?: ReturnType<typeof change>[];
  count?: number;
  latest?: string;
  closed?: boolean;
  incomplete?: boolean;
  unavailable?: boolean;
  tree?: typeof files;
};

// 実際の github-script を手元で実行する。GitHub への読み書きはすべて模擬する。
async function run({ reviews = [], comments = [], commits = [change()], count = commits.length, latest = "current",
    closed = false, incomplete = false, unavailable = false, tree = files }: Input) {
  const logs: string[] = [];
  const writes: { state: string; description: string }[] = [];
  let reads = 0, treeReads = 0;
  const get = async () => ({ data: {
    state: reads && closed ? "closed" : "open", head: { sha: reads++ ? latest : "current" }, commits: count,
  } });
  const getTree = async (args: object) => {
    assert.deepEqual({ ...args }, { owner, repo: name, tree_sha: "main", recursive: "1" });
    treeReads++;
    if (unavailable) throw new Error("HTTP 403");
    return { data: { tree, truncated: incomplete } };
  };
  const createCommitStatus = async (status: Record<string, string>) => {
    assert.equal(reads, 2);
    assert.equal(status.context, "cross-review");
    assert.equal(status.sha, "current");
    assert.equal(status.target_url, `https://github.com/${repo}/actions/runs/42`);
    assert.ok(status.description.length <= 140);
    writes.push({ state: status.state, description: status.description });
  };
  const github = {
    rest: {
      pulls: { get, listCommits: commits, listReviews: reviews },
      issues: { listComments: comments }, git: { getTree }, repos: { createCommitStatus },
    },
    paginate: async (list: unknown, args: Record<string, number>) => {
      assert.equal(args.per_page, 100);
      assert.equal(args.issue_number ?? args.pull_number, 151);
      return list;
    },
  };
  const context = { repo: { owner, repo: name }, payload: { issue: { number: 151 } },
    serverUrl: "https://github.com", runId: 42 };
  await publish.runInNewContext({ github, context, core: { info: (line: string) => logs.push(line) } });
  assert.equal(writes.length, latest !== "current" || closed ? 0 : 1);
  return { ...writes[0], treeReads, logs: logs.join("\n") };
}

const status = (text: string) => run({ reviews: [signed(text)] });

test("権限、PR ごとの直列化、fork の制限、レビューの編集と取り消しを保ち、checkout しない", () => {
  assert.deepEqual(workflow.permissions, { "pull-requests": "read", issues: "read", statuses: "write" });
  assert.deepEqual(workflow.concurrency, {
    group: "cross-review-pr-${{ github.event.pull_request.number || github.event.issue.number }}", queue: "max",
  });
  assert.deepEqual(workflow.on, {
    pull_request: { types: ["opened", "synchronize", "reopened", "ready_for_review"] },
    pull_request_review: { types: ["submitted", "edited", "dismissed"] }, issue_comment: { types: ["created", "edited"] },
  });
  assert.match(String(job.if), /github\.event\.issue\.pull_request/);
  assert.match(String(job.if), /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
  assert.equal(steps.length, 1);
  assert.match(String(step.uses), /^actions\/github-script@[0-9a-f]{40}$/);
  assert.doesNotMatch(script, /require\(|import\(|eval\(|\$\{\{/);
  for (const fn of [viewId, reviewFields, isCheckProposal]) {
    assert.ok(script.includes(String(fn)), `review-viewpoints.ts の ${fn.name} を cross-review.yml にも反映してください`);
  }
});

for (const [pr, original, revised] of [
  [115, "：直してほしい点が 1 件あります\n## 直してほしいこと（1 件）\n1. explainer が載っていない。",
    body("なし", outside + "\n  防ぎ方: 観点を足す")],
  [125, "（再確認）\n直してほしい点はありません。\n## 観点ごとの確認\n結合\n## 次の Issue の候補（この PR では直さなくてよい）",
    body("結合に問題はありません。", "次の Issue の候補です。今回は直さなくてよいです。")],
  [129, "：直してほしい点が 1 件あります\n## 直してほしいこと（1 件）\n1. AGENTS.md から資料の中身の説明が消えた。",
    body("なし", "- 要修正: 資料の中身の説明を戻す。\n  観点: なし\n  防ぎ方: 検査にする（#116）")],
] as const) {
  test(`#${pr} のレビューを短く再現し、旧形式は失敗、2 節と修正要求に応じた欄で成功する`, async () => {
    const before = await status(signature + original);
    assert.equal(before.state, "failure");
    assert.match(before.logs, /## 観点ごと.*## 観点の外/);
    assert.equal((await status(revised)).state, "success");
  });
}

test("スキルの記入例はそのまま通り、失敗例に置き換えると直し方が出る", async () => {
  const guide = readFileSync(join(import.meta.dirname, "../../.apm/skills/design-viewpoints/SKILL.md"), "utf8");
  const sample = /```md\r?\n(検査の担当のレビュー[^]*?)\r?\n```/.exec(guide)?.[1];
  assert.ok(sample);
  assert.ok(sample.endsWith("<!-- review-verdict: fix -->"));
  assert.equal((await status(sample)).state, "success");
  const failure = await status(sample.replace("防ぎ方: 観点を足す", "防ぎ方: 注意する"));
  assert.equal(failure.state, "failure");
  assert.match(failure.logs, /防ぎ方: 観点を足す/);
});

test("末尾の判定が fix なら、2 節の下に番号付きの指摘を移すだけでは通らない", async () => {
  const fix = "\n<!-- review-verdict: fix -->";
  const numbered = body("1. 直し方に変更先を書く。", "2. 説明図を載せる。") + fix;
  const corrected = body(inside, outside + "\n  防ぎ方: 観点を足す") + fix;
  for (const text of [
    numbered, body() + fix, numbered.replaceAll("\n", "\r\n") + "\r\n",
    numbered + "\n\n\n---\n_Generated by [tool](https://example.invalid/)_",
    body("なし", "```md\n" + inside + "\n```") + fix,
  ]) {
    const result = await status(text);
    assert.equal(result.state, "failure");
    assert.match(result.logs, /直してほしい項目を「- 要修正:」で始め/);
    assert.equal(result.treeReads, 0);
  }
  assert.equal((await run({ reviews: [signed(corrected), signed(numbered)] })).state, "failure");
  assert.equal((await run({ reviews: [signed(numbered), signed(corrected)] })).state, "success");
  assert.equal((await run({ reviews: [{ ...signed(numbered), commit_id: "previous" }] })).state, "success");
});

test("merge で修正なしなら通り、本文の途中にある fix の例は判定に使わない", async () => {
  const merge = "\n<!-- review-verdict: merge -->";
  for (const text of [body(), body("なし", "例\n<!-- review-verdict: fix -->")]) {
    assert.equal((await status(text + merge)).state, "success");
  }
});

test("修正なしや判断を求めるレビューも 2 節が要る。任意の提案や末尾の判定に欄を求めない", async () => {
  for (const ending of ["", "<!-- review-verdict: ok -->", "<!-- review-verdict: judge -->"]) {
    const review = (body("直してほしい点はありません。", "管理者に判断を求めます。") + "\n" + ending).replaceAll("\n", "\r\n");
    const result = await status(review);
    assert.equal(result.state, "success");
    assert.equal(result.treeReads, 0);
    for (const heading of ["## 観点ごと", "## 観点の外"]) {
      assert.equal((await status(review.replace(heading, heading + "の確認"))).state, "failure");
    }
  }
  assert.equal((await status(body(inside) + "\n<!-- review-verdict: fix -->")).state, "success");
  assert.equal((await status(body("なし", "<!-- review-verdict: ok -->"))).state, "failure");
});

test("引用、コード例、コメントの見出しや要修正を数えない", async () => {
  for (const example of [
    "> ## 観点の外\n> - 要修正: 例", "    ## 観点の外\n    - 要修正: 例",
    "````md\n## 観点の外\n```\n- 要修正: 例\n````", "~~~\n## 観点の外\n- 要修正: 例\n~~~",
    "<!--\n## 観点の外\n- 要修正: 例\n-->",
  ]) {
    assert.equal((await status(signature + "\n## 観点ごと\nなし\n" + example)).state, "failure");
    assert.equal((await status(body() + "\n" + example)).state, "success");
  }
});

test("各項目の直下に観点が 1 件必要。次の指摘や節から流用しない", async () => {
  for (const item of [
    request, request + "\n" + inside, request + "\n\n  観点: VIEW-e6xz",
    request + "\n## 説明\n  観点: VIEW-e6xz", request + "\n- 任意の提案\n  観点: VIEW-e6xz",
    inside + "\n  観点: なし", request + "\n  観点: 参考", request + "\n  観点:",
  ]) {
    const result = await status(body(item));
    assert.equal(result.state, "failure");
    assert.match(result.logs, /4 行目.*観点: VIEW-xxxx.*観点: なし/);
  }
  assert.equal((await status(body(inside + "\n" + inside, "任意の提案"))).state, "success");
});

test("観点の外だけで防ぎ方を確かめ、種類・見逃した理由や返信の書式は求めない", async () => {
  for (const value of ["観点を足す", "VIEW-8q3d を直す", "検査にする（#151）", "仕組みにしない（毎回、判断が異なる）"]) {
    assert.equal((await status(body(inside, outside + "\n  防ぎ方: " + value))).state, "success");
  }
  for (const value of ["", "注意する", "検査にする（#0）", "検査にする", "仕組みにしない（　）",
    "観点を足す\n  防ぎ方: 観点を足す", "\n- 補足\n  防ぎ方: 観点を足す"]) {
    const result = await status(body(inside, outside + "\n  防ぎ方: " + value));
    assert.equal(result.state, "failure");
    assert.match(result.logs, /防ぎ方: 観点を足す.*検査にする.*仕組みにしない/);
  }
  assert.equal((await status(body("なし", outside))).state, "failure");
  assert.equal((await run({ reviews: [signed(body(inside)), signed("検査の担当：確認しました。")] })).state, "success");
});

test("実在する観点ファイルから ID を取り、書式や場所の違うものとリンクを除く", async () => {
  const ids = files.map(({ path, mode }) => viewId(path, mode));
  assert.ok(ids.includes("VIEW-8q3d") && ids.includes("VIEW-e6xz"));
  const target = "VIEW-1234.example.md";
  const good = { path: directory + target, mode: "100755" };
  const review = body(inside.replace("VIEW-e6xz", "VIEW-1234"));
  assert.equal((await run({ reviews: [signed(review)], tree: [good] })).state, "success");
  for (const path of [target, directory + "other/" + target, directory + "VIEW-1234.md", directory + "VIEW-1234..md",
    directory + "VIEW-iiii.example.md", directory + "VIEW-12345.example.md", directory + target + ".txt"]) {
    assert.equal(viewId(path, "100644"), undefined);
  }
  const result = await run({ reviews: [signed(review)], tree: [...files, { ...good, mode: "120000" }] });
  assert.equal(result.state, "failure");
  assert.match(result.logs, /main の .*viewpoints.*ID/);
  assert.equal((await status(body("なし", outside + "\n  防ぎ方: VIEW-zzzz を直す"))).state, "failure");
  assert.equal((await status(body(inside + "\n" + inside.replace("VIEW-e6xz", "VIEW-zzzz")))).state, "failure");
});

test("一覧の取得失敗や欠落は未定義 ID と区別し、本文の値をログに書かない", async () => {
  for (const fault of [{ incomplete: true }, { unavailable: true }]) {
    const result = await run({ ...fault, reviews: [signed(body(inside))] });
    assert.equal(result.state, "failure");
    assert.match(result.description, /一覧を取得できません/);
    assert.doesNotMatch(result.logs, /ID に直して/);
  }
  const result = await status(body(inside + "::warning::secret"));
  assert.equal(result.state, "failure");
  assert.doesNotMatch(result.logs, /secret/);
});

test("先頭行、投稿者、提出状態で絞る。未レビューなら従来どおり依頼先を示す", async () => {
  const missing = await run({});
  assert.equal(missing.state, "failure");
  assert.match(missing.description, /検査の担当のレビューなし.*レビューを依頼/);
  assert.equal(missing.treeReads, 0);
  for (const review of [signed("\n" + body()), signed(body(), "DISMISSED"), signed(body(), "PENDING"),
    signed(body(), "COMMENTED", "another"), signed(body(), "COMMENTED", bot)]) {
    assert.match((await run({ reviews: [review] })).description, /検査の担当のレビューなし/);
  }
  for (const state of ["APPROVED", "COMMENTED", "CHANGES_REQUESTED"]) {
    assert.equal((await run({ reviews: [signed(body(), state), signed(signature, "DISMISSED")] })).state, "success");
  }
  assert.equal((await run({ reviews: [signed(body()), signed(signature)] })).state, "failure");
});

test("同じ head の旧形式を残したまま、新形式のレビューを提出し直せる", async () => {
  const old = { ...signed(signature + "\n## 直してほしいこと\n1. 説明図を載せる。"), id: 10 };
  const corrected = signed(body(inside) + "\n<!-- review-verdict: fix -->");
  const result = await run({ reviews: [old, corrected] });
  assert.equal(result.state, "success");
  assert.equal(result.treeReads, 1);
  assert.doesNotMatch(result.logs, /レビュー 10/);
});

test("現 head の最後の署名付きレビューが不正なら、前の成功や後の対象外レビューで通さない", async () => {
  const good = { ...signed(body(inside)), id: 10 };
  const invalid = signed(body(request) + "\n<!-- review-verdict: ok -->");
  const later = [
    { ...signed(body()), commit_id: "previous" }, signed(body(), "PENDING"), signed(body(), "DISMISSED"),
    signed(body(), "COMMENTED", "another"), signed("補足です。"),
  ];
  const result = await run({ reviews: [good, invalid, ...later] });
  assert.equal(result.state, "failure");
  assert.match(result.logs, /レビュー 12 の 4 行目.*観点:/);
  assert.equal(result.treeReads, 0);
});

test("他の head の署名は相互レビューに数え、旧形式や古い VIEW の照合を求めない", async () => {
  const old = { ...signed(signature), commit_id: "previous" };
  const obsolete = { ...signed(body(inside.replace("VIEW-e6xz", "VIEW-zzzz"))), commit_id: "previous" };
  for (const reviews of [[old], [obsolete], [old, signed(body())], [signed(body()), old]]) {
    const result = await run({ reviews, unavailable: true });
    assert.equal(result.state, "success");
    assert.equal(result.treeReads, 0);
  }
  assert.equal((await run({ reviews: [old, signed(signature)] })).state, "failure");
});

test("両担当、マージ、実装の担当のレビューと完了コメントの判定を保つ", async () => {
  const complete = '<!-- codex-review-state:v1 {"code_review":{"status":"completed"}} -->';
  const commits = [inspection, change()];
  const reviews = [signed(body())];
  assert.equal((await run({ commits: [change("ignore", 2)] })).state, "success");
  assert.equal((await run({ commits, reviews: [...reviews, signed("", "COMMENTED", bot)] })).state, "success");
  assert.equal((await run({ commits: [inspection], reviews: [signed("", "APPROVED", bot)] })).state, "success");
  for (const [login, text, state] of [
    [bot, complete, "success"], [owner, complete, "failure"], [bot, complete.replace("completed", "pending"), "failure"],
    [bot, "<!-- codex-review-state:v1 broken -->", "failure"],
  ]) {
    assert.equal((await run({ commits, reviews, comments: [{ user: { login }, body: text }] })).state, state);
  }
  assert.equal((await run({ commits, comments: [{ user: { login: bot }, body: complete }] })).state, "failure");
  assert.equal((await run({ commits, reviews: [signed(body(inside))], incomplete: true })).state, "failure");
});

test("一覧の件数違い、判定中の head 変更と PR の終了では status を書かない", async () => {
  await assert.rejects(run({ count: 2 }), /コミット一覧/);
  await run({ latest: "new", reviews: [signed(body(inside))] });
  await run({ closed: true });
});
