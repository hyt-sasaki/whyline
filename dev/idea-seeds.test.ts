import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { collect, issueDraft, jsonLines, parseSeed, render, type Seed } from "./idea-seeds.ts";

const here = import.meta.dirname;
const contract = readFileSync(join(here, "idea-seeds.md"), "utf8");
const [seedExample, writeBackExample] = [...contract.matchAll(/```jsonl\n(.*?)\n```/g)].map(match => match[1]);
const [seed] = jsonLines(seedExample, "契約の例", parseSeed);
const now = "2026-12-20";
const privateHosts = ["notes.example.org"];
const product = { id: seed.id, action: "promote" as const, track: "product" as const, reason: "確認を楽にする", viewpoint: "使う人が多い" };
const issues = [
  { number: 1, title: "出力形式", body: "期限を表示する", state: "closed" as const },
  { number: 2, title: "期限を表示する", body: "", state: "open" as const },
  { number: 3, title: "色", body: null, state: "open" as const },
];

test("契約の例を読み、出た回数と未完了・終了の候補を並べる", () => {
  const [row] = collect([seed, { ...seed, lastSeen: "2026-12-20" }], issues, now, 14);
  assert.equal(row.sightings, 2);
  assert.equal(row.remaining, 14);
  assert.deepEqual(row.related.map(i => i.number), [2, 1]);
  const [csv] = collect([{ ...seed, title: "CSV の期限を表示する" }], issues, now, 14);
  assert.deepEqual(csv.related, [], "CSV がどこにもない候補は、一般語が似ていても出さない");
  assert.deepEqual(JSON.parse(writeBackExample), { id: seed.id, issue: 42 });
  assert.doesNotMatch(render([row], [], now, privateHosts), /notes\.example\.org/);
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
  const safe = issueDraft(seed, product, ["notes.example.org"], "開発者体験");
  assert.deepEqual(safe.labels, ["from:seed", "kind:decision"]);
  assert.equal(safe.milestone, undefined);
  assert.match(safe.body, /https:\/\/example\.com\/time/);
  assert.doesNotMatch(safe.body, /notes\.example\.org|seed-01/);
  for (const reason of ["[メモ](https://team.NOTES.example.org/x)", "http://notes%2eexample.org:80/x", "https&colon;//notes&#46;example.org/x", seed.privateRef ?? ""]) {
    assert.throws(() => issueDraft(seed, { ...product, reason }, ["notes.example.org"], "開発者体験"), /非公開の参照/);
  }
  const dev = issueDraft({ ...seed, targets: ["検査時間"] }, { ...product, track: "dev" }, ["notes.example.org"], "開発者体験");
  assert.deepEqual(dev.labels, ["from:seed"]);
  assert.equal(dev.milestone, "開発者体験");
  assert.match(dev.body, /改善したい指標: 検査時間/);
});

for (const [name, output] of [
  ["仕分け資料", (s: Seed) => render(collect([s], [], now, 14), [], now, privateHosts)],
  ["投稿案", (s: Seed) => issueDraft(s, product, privateHosts, "開発者体験").body],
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

  test(`${name}に書ける URL はその種の publicRefs にあるものだけ`, () => {
    for (const summary of ["[資料](https://EXAMPLE.com/time)を見る。", "https://example.com/time、次へ。", "https://example.com/time."]) {
      assert.ok(output({ ...seed, summary }).includes(summary));
    }
    for (const ref of ["https://example.com/Time_(UTC)", "https://example.com/time!"]) {
      assert.ok(output({ ...seed, summary: `[時刻](${ref})。`, publicRefs: [ref] }).includes(ref));
    }
    for (const summary of ["[別の資料](https://example.com/Time)", "https://example.com/time?secret=1。", "http://elsewhere.example/", "https://%zz"]) {
      assert.throws(() => output({ ...seed, summary }), /publicRefs/);
    }
  });
}

test("仕分け資料の ID、似た Issue、マイルストーンも出力前に検査する", () => {
  const [row] = collect([seed], issues, now, 14);
  const other = { ...row, seed: { ...seed, id: "種2", privateRef: "private:123", publicRefs: [] } };
  const report = (item: typeof row, milestones: string[] = []) => render([row, item], milestones, now, privateHosts);
  assert.throws(() => report({ ...other, seed: { ...other.seed, id: "notes.example.org" } }), /非公開の参照/);
  assert.throws(() => report({ ...other, related: [{ ...issues[0], title: seed.publicRefs[0] }] }), /publicRefs/);
  assert.throws(() => report(other, ["private:123"]), /非公開の参照/);
  assert.throws(() => report(other, ["https://elsewhere.example"]), /publicRefs/);
});

test("投稿案の理由、観点、指標、マイルストーンにも未登録の URL を載せない", () => {
  const link = "https://example.com/other";
  const dev = { ...product, track: "dev" as const };
  assert.throws(() => issueDraft(seed, { ...product, reason: "[メモ](https://notes%2eexample.org)" }, privateHosts, ""), /非公開の参照/);
  assert.throws(() => issueDraft(seed, { ...product, viewpoint: link }, privateHosts, ""), /publicRefs/);
  assert.throws(() => issueDraft({ ...seed, targets: [link] }, dev, privateHosts, "開発者体験"), /publicRefs/);
  assert.throws(() => issueDraft(seed, dev, privateHosts, link), /publicRefs/);
});

test("既定の Markdown アダプタから3件の仕分け資料が出る", () => {
  const raw = execFileSync(process.execPath, [join(here, "markdown-seeds.ts"), join(here, "idea-seeds-fixtures")], { encoding: "utf8" });
  const seeds = jsonLines(raw, "Markdown", parseSeed);
  assert.equal(seeds.length, 3);
  const output = render(collect(seeds, [], now, 14), ["開発者体験"], now, privateHosts);
  assert.match(output, /CSV の列名[\s\S]+検査の出力[\s\S]+通知色の案[\s\S]+期限切れ/);
  assert.doesNotMatch(output, /notes\.example\.org|本文は読み込まない/);
});

test("公開前に全件を検査し、手元の明示公開だけ作成結果を書き戻す", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "idea-seeds-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = join(dir, "config.json"), decisions = join(dir, "decisions.jsonl");
  const calls = join(dir, "calls"), writeBack = join(dir, "write-back");
  const adapter = join(dir, "adapter.cjs");
  const s2 = { ...seed, id: "seed-02", title: "もう一つの種" };
  writeFileSync(adapter, `if (process.argv[2]) require("fs").writeFileSync(process.argv[2], require("fs").readFileSync(0)); else console.log(${JSON.stringify(JSON.stringify(seed) + "\n" + JSON.stringify(s2))});`);
  writeFileSync(config, JSON.stringify({ repository: "example/whyline", read: [process.execPath, adapter],
    writeBack: [process.execPath, adapter, writeBack], privateHosts: ["notes.example.org"] }));
  writeFileSync(join(dir, "gh"), `#!/bin/sh
case "$1 $2" in
  'api --paginate') case "$4" in *milestones*) echo '[[{"title":"開発者体験"}]]';; *) echo '[[]]';; esac ;;
  'issue create') cat > "$SEED_CALLS"; printf '%s\\n' https://github.com/example/whyline/issues/42 ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
  const run = (extra: string[] = [], ci = false) => spawnSync(process.execPath, [
    join(here, "idea-seeds.ts"), config, decisions, ...extra,
  ], { env: { ...process.env, PATH: dir + ":" + process.env.PATH, SEED_CALLS: calls, CI: ci ? "true" : "", GITHUB_ACTIONS: "" }, encoding: "utf8" });
  const selection = { id: seed.id, action: "promote", track: "product", reason: "確認する", viewpoint: "使いやすさ" };
  // Dates come from the contract example; keep the CLI integration independent of today's date.
  const active = new Date().toISOString().slice(0, 10);
  writeFileSync(adapter, readFileSync(adapter, "utf8").replaceAll("2026-12-12", active).replaceAll("2026-12-19", active));
  writeFileSync(decisions, JSON.stringify(selection));
  assert.equal(run().status, 0);
  assert.throws(() => readFileSync(calls), { code: "ENOENT" });
  assert.match(run(["--publish"], true).stderr, /手元で確認/);
  writeFileSync(decisions, JSON.stringify(selection) + "\n" + JSON.stringify({ ...selection, id: s2.id, reason: "https://notes.example.org/x" }));
  assert.equal(run(["--publish"]).status, 1);
  assert.throws(() => readFileSync(calls), { code: "ENOENT" });
  writeFileSync(decisions, JSON.stringify(selection) + "\n" + JSON.stringify({ ...selection, id: s2.id, reason: "[資料](https://example.com/other)" }));
  const refused = run(["--publish"]);
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout, "");
  assert.match(refused.stderr, /publicRefs/);
  assert.doesNotMatch(refused.stderr, /example\.com/);
  assert.throws(() => readFileSync(calls), { code: "ENOENT" });
  assert.throws(() => readFileSync(writeBack), { code: "ENOENT" });
  writeFileSync(decisions, JSON.stringify(selection));
  const published = run(["--publish"]);
  assert.equal(published.status, 0, published.stderr);
  assert.match(published.stdout, /issues\/42/);
  assert.doesNotMatch(readFileSync(calls, "utf8"), /notes\.example\.org/);
  assert.deepEqual(JSON.parse(readFileSync(writeBack, "utf8")), { id: seed.id, issue: 42 });
});
