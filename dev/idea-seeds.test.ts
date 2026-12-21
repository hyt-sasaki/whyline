import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { collect, issueDraft, jsonLines, parseSeed, privateRefs, render, type Seed } from "./idea-seeds.ts";

const here = import.meta.dirname;
const contract = readFileSync(join(here, "idea-seeds.md"), "utf8");
const [seedExample, writeBackExample] = [...contract.matchAll(/```jsonl\n(.*?)\n```/g)].map(match => match[1]);
const [seed] = jsonLines(seedExample, "契約の例", parseSeed);
const now = "2026-12-20";
const privateHosts = ["notes.example.org"];
const refs = privateRefs([seed]);
const product = { id: seed.id, action: "promote" as const, track: "product" as const, reason: "確認を楽にする", viewpoint: "使う人が多い" };
const moveUrl = /URL は publicRefs に書く/;
const disguisedLinks = [
  '[資料](<https://example.com"@notes%2eexample.org/secret>)',
  '["資料"](https://example.com/)',
  "[資料](//notes%2eexample.org/secret)",
];
const issues = [
  { number: 1, title: "出力形式", body: "期限を表示する", state: "closed" as const },
  { number: 2, title: "期限を表示する", body: "", state: "open" as const },
  { number: 3, title: "色", body: null, state: "open" as const },
];

test("契約の例を読み、出た回数と未完了・終了の候補を並べる", () => {
  const inputs = [seed, { ...seed, lastSeen: "2026-12-20" }];
  const [row] = collect(inputs, issues, now, 14);
  assert.equal(row.sightings, 2);
  assert.equal(row.remaining, 14);
  assert.deepEqual(row.related.map(i => i.number), [2, 1]);
  const [csv] = collect([{ ...seed, title: "CSV の期限を表示する" }], issues, now, 14);
  assert.deepEqual(csv.related, [], "CSV がどこにもない候補は、一般語が似ていても出さない");
  assert.deepEqual(JSON.parse(writeBackExample), { id: seed.id, issue: 42 });
  assert.doesNotMatch(render([row], [], now, privateHosts, privateRefs(inputs)), /notes\.example\.org/);
});

test("14日で期限切れになり、再出現なら残り日数が戻る", () => {
  const earlier = { ...seed, firstSeen: "2026-12-01", lastSeen: "2026-12-06" };
  assert.equal(collect([earlier], [], now, 14)[0].remaining, 0);
  assert.equal(collect([earlier, seed], [], now, 14)[0].remaining, 13);
});

test("不正な2行目の場所と直し方を出す", () => {
  assert.throws(() => jsonLines(seedExample + '\n{"id":"invalid"}', "アダプタの出力", parseSeed),
    /2 行目: title に空でない文字列/);
  assert.throws(() => parseSeed({ ...seed, firstSeen: "2026-02-30" }), /実在する日付/);
});

test("公開案から置き場を外し、見つけた非公開 URL では案も拒む", () => {
  const safe = issueDraft(seed, product, privateHosts, "開発者体験", refs);
  assert.deepEqual(safe.labels, ["from:seed", "kind:decision"]);
  assert.equal(safe.milestone, undefined);
  assert.match(safe.body, /https:\/\/example\.com\/time/);
  assert.doesNotMatch(safe.body, /notes\.example\.org|seed-01/);
  for (const reason of ["[メモ](https://team.NOTES.example.org/x)", "http://notes%2eexample.org:80/x", "https&colon;//notes&#46;example.org/x", seed.privateRef ?? ""]) {
    assert.throws(() => issueDraft(seed, { ...product, reason }, privateHosts, "開発者体験", refs), /非公開の参照/);
  }
  const dev = issueDraft({ ...seed, targets: ["検査時間"] }, { ...product, track: "dev" }, privateHosts, "開発者体験", refs);
  assert.deepEqual(dev.labels, ["from:seed"]);
  assert.equal(dev.milestone, "開発者体験");
  assert.match(dev.body, /改善したい指標: 検査時間/);
});

for (const [name, output] of [
  ["仕分け資料", (s: Seed) => render(collect([s], [], now, 14), [], now, privateHosts, privateRefs([s]))],
  ["投稿案", (s: Seed) => issueDraft(s, product, privateHosts, "開発者体験", privateRefs([s])).body],
] as const) {
  test(`${name}で非公開の参照と、正規化すると非公開ホストを指すリンクを拒む`, () => {
    assert.throws(() => output({ ...seed, privateRef: "private:123", title: "確認 private:123" }), /非公開の参照/);
    assert.throws(() => output({ ...seed, summary: seed.publicRefs[0], privateRef: "https://example%2ecom/time" }), /非公開の参照/);
    for (const summary of ["[メモ](https://notes%2eexample.org)", "https://team.notes%2Eexample.org。", "notes.example.org、", "[メモ](https:notes%2eexample.org)"]) {
      assert.throws(() => output({ ...seed, summary }), /非公開の参照/);
    }
    const ref = "https://notes%2eexample.org";
    assert.throws(() => output({ ...seed, summary: `[メモ](${ref})`, publicRefs: [ref] }), /非公開の参照/);
  });

  test(`${name}では引用符を含むリンクとプロトコルを省いたリンクを拒む`, () => {
    for (const summary of disguisedLinks) {
      assert.throws(() => output({ ...seed, publicRefs: ["https://example.com/"], summary }), moveUrl);
    }
  });

  test(`${name}の文章に登録済みの URL やリンクの記号を入れても出力しない`, () => {
    for (const summary of ["[資料](https://EXAMPLE.com/time)を見る。", "https://example.com/time、次へ。", "https://example.com/time."]) {
      assert.throws(() => output({ ...seed, summary }), moveUrl);
    }
    for (const marker of ["//", "](", "<", "%2E", "&sol;", "&#47;", "&#x2f;", "&lt;", "https:example.com"]) {
      assert.throws(() => output({ ...seed, title: "確認 " + marker }), moveUrl);
      assert.throws(() => output({ ...seed, summary: "確認 " + marker }), moveUrl);
    }
    for (const summary of ["[別の資料](https://example.com/Time)", "https://example.com/time?secret=1。", "http://elsewhere.example/", "https://%zz"]) {
      assert.throws(() => output({ ...seed, summary }), /publicRefs/);
    }
  });

  test(`${name}で URL は正規化した publicRefs からだけ公開資料に並べる`, () => {
    const summary = "R&D の確認時間を 10% 短縮する。";
    const publicRefs = ["https://EXAMPLE.com:443/Time_(UTC)", "https://example.com/time!", "https://example.com/a%20b?x=1&y=2"];
    const text = output({ ...seed, summary, publicRefs });
    assert.ok(text.includes(summary));
    const [prose, refs] = text.split(/\n#{2,3} 公開資料\n/);
    assert.doesNotMatch(prose, /https?:/);
    assert.equal(refs.trim(), "- https://example.com/Time_(UTC)\n- https://example.com/time!\n- https://example.com/a%20b?x=1&y=2");
    assert.doesNotMatch(output({ ...seed, publicRefs: [] }), /公開資料/);
    for (const ref of ["https://notes%2eexample.org", "http://team.NOTES.example.org.:80/x", "https://example%2ecom/time"]) {
      assert.throws(() => output({ ...seed, privateRef: "https://example.com/time", publicRefs: [ref] }), /非公開の参照/);
    }
    for (const ref of ["//notes.example.org", "https://name@example.com", "file:///tmp/note", "https://%zz",
      "https://example.com/[x](//notes%2eexample.org)", "https://example.com/?next=https://notes%2eexample.org"]) {
      assert.throws(() => output({ ...seed, publicRefs: [ref] }), /publicRefs/);
    }
  });
}

test("仕分け資料の ID、似た Issue、マイルストーンも出力前に検査する", () => {
  const [row] = collect([seed], issues, now, 14);
  const other = { ...row, seed: { ...seed, id: "種2", privateRef: "private:123", publicRefs: [] } };
  const allRefs = privateRefs([seed, other.seed]);
  const report = (item: typeof row, milestones: string[] = []) => render([row, item], milestones, now, privateHosts, allRefs);
  assert.throws(() => report({ ...other, seed: { ...other.seed, id: "notes.example.org" } }), /非公開の参照/);
  assert.throws(() => report({ ...other, related: [{ ...issues[0], title: seed.publicRefs[0] }] }), /publicRefs/);
  assert.throws(() => report(other, ["private:123"]), /非公開の参照/);
  assert.throws(() => report(other, ["https://elsewhere.example"]), /publicRefs/);
});

test("投稿案の理由、観点、指標、マイルストーンにも未登録の URL を載せない", () => {
  const link = "https://example.com/other";
  const dev = { ...product, track: "dev" as const };
  assert.throws(() => issueDraft(seed, { ...product, reason: "[メモ](https://notes%2eexample.org)" }, privateHosts, "", refs), /非公開の参照/);
  assert.throws(() => issueDraft(seed, { ...product, viewpoint: link }, privateHosts, "", refs), /publicRefs/);
  assert.throws(() => issueDraft({ ...seed, targets: [link] }, dev, privateHosts, "開発者体験", refs), /publicRefs/);
  assert.throws(() => issueDraft(seed, dev, privateHosts, link, refs), /publicRefs/);
  for (const value of [...disguisedLinks, seed.publicRefs[0]]) {
    assert.throws(() => issueDraft(seed, { ...product, reason: value }, privateHosts, "", refs), moveUrl);
    assert.throws(() => issueDraft(seed, { ...product, viewpoint: value }, privateHosts, "", refs), moveUrl);
  }
});

test("既定の Markdown アダプタから3件の仕分け資料が出る", () => {
  const raw = execFileSync(process.execPath, [join(here, "markdown-seeds.ts"), join(here, "idea-seeds-fixtures")], { encoding: "utf8" });
  const seeds = jsonLines(raw, "Markdown", parseSeed);
  assert.equal(seeds.length, 3);
  const output = render(collect(seeds, [], now, 14), ["開発者体験"], now, privateHosts, privateRefs(seeds));
  assert.match(output, /CSV の列名[\s\S]+検査の出力[\s\S]+通知色の案[\s\S]+期限切れ/);
  assert.doesNotMatch(output, /notes\.example\.org|本文は読み込まない/);
});

test("全行の非公開参照と正規化した公開資料の URL を照合する", () => {
  const other = { ...seed, id: "other", privateRef: "https://example%2ecom/time", publicRefs: [] };
  const inputs = [seed, other];
  const allRefs = privateRefs(inputs);
  assert.throws(() => render(collect(inputs, [], now, 14), [], now, privateHosts, allRefs), /非公開の参照/);
  assert.throws(() => issueDraft(seed, product, privateHosts, "開発者体験", allRefs), /非公開の参照/);
});

function setupCli(t: TestContext, seeds: Seed[]) {
  const dir = mkdtempSync(join(tmpdir(), "idea-seeds-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = join(dir, "config.json"), decisions = join(dir, "decisions.jsonl");
  const calls = join(dir, "calls"), writeBack = join(dir, "write-back");
  const adapter = join(dir, "adapter.cjs");
  const input = seeds.map(s => JSON.stringify(s)).join("\n");
  writeFileSync(adapter, `if (process.argv[2]) require("fs").writeFileSync(process.argv[2], require("fs").readFileSync(0)); else console.log(${JSON.stringify(input)});`);
  writeFileSync(config, JSON.stringify({ repository: "example/whyline", read: [process.execPath, adapter],
    writeBack: [process.execPath, adapter, writeBack], privateHosts: ["notes.example.org"] }));
  writeFileSync(join(dir, "gh"), `#!/bin/sh
case "$1 $2" in
  'api --paginate') case "$4" in *milestones*) echo '[[{"title":"開発者体験"}]]';; *) echo '[[]]';; esac ;;
  'issue create') cat > "$SEED_CALLS"; printf '%s\\n' https://github.com/example/whyline/issues/42 ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
  const run = (args: string[] = [], ci = false) => spawnSync(process.execPath, [
    join(here, "idea-seeds.ts"), config, ...args,
  ], { env: { ...process.env, PATH: dir + ":" + process.env.PATH, SEED_CALLS: calls, CI: ci ? "true" : "", GITHUB_ACTIONS: "" }, encoding: "utf8" });
  return { run, decisions, calls, writeBack };
}

function activeSeed(): Seed {
  const today = new Date().toISOString().slice(0, 10);
  return { ...seed, firstSeen: today, lastSeen: today };
}

function assertPrivate(result: { status: number | null; stdout: string; stderr: string }) {
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /非公開の参照/);
  assert.doesNotMatch(result.stderr, /private:/i);
}

test("同じ ID の古い行だけにある非公開参照を最新の要約に含めると資料も投稿案も出さない", t => {
  const old = { ...seed, firstSeen: "2000-01-01", lastSeen: "2000-01-01", privateRef: "private:history-123" };
  const latest = { ...activeSeed(), privateRef: undefined, summary: "確認 private:history-123" };
  const { run, decisions } = setupCli(t, [old, latest]);
  writeFileSync(decisions, JSON.stringify(product));
  assertPrivate(run());
  assertPrivate(run([decisions]));
});

test("選ばなかった別の種の非公開参照が理由にあれば投稿案も公開も止める", t => {
  const other = { ...activeSeed(), id: "other", privateRef: "private:other-123" };
  const { run, decisions, calls, writeBack } = setupCli(t, [activeSeed(), other]);
  writeFileSync(decisions, JSON.stringify({ ...product, reason: "確認 private:other-123" }));
  assert.equal(run().status, 0);
  assertPrivate(run([decisions]));
  assertPrivate(run([decisions, "--publish"]));
  assert.throws(() => readFileSync(calls), { code: "ENOENT" });
  assert.throws(() => readFileSync(writeBack), { code: "ENOENT" });
});

test("公開前に全件を検査し、手元の明示公開だけ作成結果を書き戻す", (t) => {
  const s2 = { ...activeSeed(), id: "seed-02", title: "もう一つの種" };
  const { run, decisions, calls, writeBack } = setupCli(t, [activeSeed(), s2]);
  const selection = { id: seed.id, action: "promote", track: "product", reason: "確認する", viewpoint: "使いやすさ" };
  writeFileSync(decisions, JSON.stringify(selection));
  assert.equal(run([decisions]).status, 0);
  assert.throws(() => readFileSync(calls), { code: "ENOENT" });
  assert.match(run([decisions, "--publish"], true).stderr, /手元で確認/);
  writeFileSync(decisions, JSON.stringify(selection) + "\n" + JSON.stringify({ ...selection, id: s2.id, reason: "https://notes.example.org/x" }));
  assert.equal(run([decisions, "--publish"]).status, 1);
  assert.throws(() => readFileSync(calls), { code: "ENOENT" });
  writeFileSync(decisions, JSON.stringify(selection) + "\n" + JSON.stringify({ ...selection, id: s2.id, reason: "[資料](https://example.com/other)" }));
  const refused = run([decisions, "--publish"]);
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout, "");
  assert.match(refused.stderr, /publicRefs/);
  assert.doesNotMatch(refused.stderr, /example\.com/);
  assert.throws(() => readFileSync(calls), { code: "ENOENT" });
  assert.throws(() => readFileSync(writeBack), { code: "ENOENT" });
  writeFileSync(decisions, JSON.stringify(selection));
  const published = run([decisions, "--publish"]);
  assert.equal(published.status, 0, published.stderr);
  assert.match(published.stdout, /issues\/42/);
  assert.doesNotMatch(readFileSync(calls, "utf8"), /notes\.example\.org/);
  assert.deepEqual(JSON.parse(readFileSync(writeBack, "utf8")), { id: seed.id, issue: 42 });
});
