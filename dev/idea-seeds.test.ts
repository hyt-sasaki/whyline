import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { collect, issueDraft, jsonLines, parseSeed, render } from "./idea-seeds.ts";

const here = import.meta.dirname;
const contract = readFileSync(join(here, "idea-seeds.md"), "utf8");
const [seedExample, writeBackExample] = [...contract.matchAll(/```jsonl\n(.*?)\n```/g)].map(match => match[1]);
const [seed] = jsonLines(seedExample, "契約の例", parseSeed);
const now = "2026-12-20";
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
  assert.doesNotMatch(render([row], [], now), /notes\.example\.org/);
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
  const product = { id: seed.id, action: "promote" as const, track: "product" as const, reason: "確認を楽にする", viewpoint: "使う人が多い" };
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

test("既定の Markdown アダプタから3件の仕分け資料が出る", () => {
  const raw = execFileSync(process.execPath, [join(here, "markdown-seeds.ts"), join(here, "idea-seeds-fixtures")], { encoding: "utf8" });
  const seeds = jsonLines(raw, "Markdown", parseSeed);
  assert.equal(seeds.length, 3);
  const output = render(collect(seeds, [], now, 14), ["開発者体験"], now);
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
  writeFileSync(decisions, JSON.stringify(selection));
  const published = run(["--publish"]);
  assert.equal(published.status, 0, published.stderr);
  assert.match(published.stdout, /issues\/42/);
  assert.doesNotMatch(readFileSync(calls, "utf8"), /notes\.example\.org/);
  assert.deepEqual(JSON.parse(readFileSync(writeBack, "utf8")), { id: seed.id, issue: 42 });
});
