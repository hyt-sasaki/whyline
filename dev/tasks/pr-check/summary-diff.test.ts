import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitOutput } from "../../modules/external/git.ts";
import { createRepo } from "./output-diff.ts";
import { compareEntries, decisionsLevel, figure, readSource, type Change, type Entries } from "../../../apm/.apm/skills/whyline-explainer/scripts/public.ts";
import { behaviorLevel, interfaceLevel } from "./map.ts";
import { display } from "./places.ts";

/** 図の HTML と、列ごとの名前。渡さない段は、変わらない段にする。 */
function columns(changes: Map<string, Change>, readers: Parameters<typeof figure>[1]) {
  const none = () => ({ line: "変わらない" });
  const { html } = figure(changes.keys(), { interface: none, behavior: none, checks: none, decisions: none, ...readers });
  const side = (name: string) => [...html.matchAll(new RegExp(`<div class="item ${name}"><b>.*?</small>`, "g"))].flatMap(([item]) => [...item.matchAll(/<span>(.*?)<\/span>/g)].map(([, text]) => text));
  return { html, gone: side("gone"), changed: side("changed"), added: side("added") };
}

test("要点の図の枠は、コマンド、利用者に渡すファイル、要件と決定を、なくなる、変わる、増えるに分けて名前を出す", () => {
  const entries = (items: Record<string, string>): Entries => new Map(Object.entries(items));
  const all = (found: ReturnType<typeof columns>) => [found.gone, found.changed, found.added];
  const change = new Map<string, Change>([["rules/gone.rq", { before: "a" }], ["rules/kept.rq", { before: "a", after: "b" }], ["rules/new.rq", { after: "a" }]]);
  const sent = new Map([...change.keys()].map(path => [path, `${path}（1 行）`]));
  const tasks = compareEntries(entries({ "コマンド a": "1", "コマンド b": "1" }), entries({ "コマンド b": "2", "コマンド c": "1" }));
  const found = columns(change, { interface: () => interfaceLevel(tasks, ["コマンド b", "コマンド c"], sent, change) });
  assert.deepEqual(all(found), [["コマンド a", "rules/gone.rq（1 行）"], ["コマンド b", "rules/kept.rq（1 行）"], ["コマンド c", "rules/new.rq（1 行）"]]);
  assert.match(found.html, /この図にないファイル：0</);

  const ledger = new Map<string, Change>([["ledger/reqs.cue", { before: "REQ-0001 REQ-0002", after: "REQ-0002 DEC-0003" }], ["ledger/goals.cue", { before: "a", after: "b" }], ["ledger/pending/SPEC-0004.cue", { before: "" }]]);
  const [before, after] = [entries({ "REQ-0001 の statement": "消す", "REQ-0002 の statement": "前" }), entries({ "REQ-0002 の statement": "後", "DEC-0003 の text": "足す" })];
  const nodes = columns(ledger, { decisions: () => decisionsLevel(compareEntries(before, after), [...before.keys()], [...after.keys()], ["SPEC-0004"], ledger) });
  assert.deepEqual(all(nodes), [["REQ-0001"], ["REQ-0002", "SPEC-0004"], ["DEC-0003"]]);
  assert.match(nodes.html, /この図にないファイル：1（ledger\/goals\.cue）</);

  const types = compareEntries(entries({ "src/a.ts の x": "1", "src/a.ts の y": "1" }), entries({ "src/a.ts の y": "2", "src/b.ts の z": "1", "src/b.ts の w": "1" }));
  const src = new Map<string, Change>(["src/a.ts", "src/b.ts", "src/c.ts"].map(path => [path, { before: "a", after: "b" }]));
  const { html } = columns(src, { behavior: () => behaviorLevel(types, 3) });
  assert.deepEqual([...html.matchAll(/<span class="side (\w+)">.*?src\/ の関数と型：(\d) 件/g)].map(([, side, count]) => side + count), ["gone1", "changed1", "added2"]);
  assert.match(html, /この図にないファイル：1（src\/c\.ts）</);
});

test("合否を決めるコードは、一覧に載せない表示と集計のコードを import しない", () => {
  const files = gitOutput(["ls-files", "--", "dev/*.ts", ".github/*.ts"]).split("\n").filter(path => path && !/\.test\.ts$|fixture/.test(path));
  const used = files.filter(path => !display.test(path)).flatMap(path => {
    const { imports, effects } = readSource(path, readFileSync(path, "utf8"));
    return [...imports.values(), ...effects].filter(from => display.test(from.split(" ")[0])).map(from => `${path} → ${from}`);
  });
  assert.deepEqual(used, [], "使う側を表示だけのコードに移すか、places.ts の display から外してください。");
});

test("summary:diff は、公開する形、コマンド、要件の前後を出し、関数の中身だけの変更は出さない。読めない所は「比べられない」と出し、ほかの所は比べる", () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-summary-"));
  const root = join(tmp.path, "repo");
  const ledger = (statement: string) => `package ledger\nnodes: "REQ-0001": {kind: "Req", statement: "${statement}"}\n`;
  const marker = "ledger/pending/REQ-0001.cue";
  const main = (usage: string) => `console.error("${usage}");\nprocess.exitCode = 2;\n`;
  const input = (type: string) => `import type { ${type} as Input } from "node:fs";\nexport function size(value: Input) { return String(value.size); }\n`;
  const author = ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid"];
  createRepo(root, {
    base: {
      "ledger/reqs.cue": ledger("前の文"),
      [marker]: "package ledger\n",
      "src/main.ts": main("cannot evaluate: Usage: whyline init | whyline check"),
      "src/a.ts": "export function kept(a: number) { return a; }\nexport function grown(a: string) { return a; }\nexport const gone = 1;\n",
      "src/b.ts": input("Stats"),
      "src/c.ts": 'export type Mark = "a  b";\n',
      "apm/SKILL.md": "a\n",
      "dev/a.test.ts": "\n",
    },
    change: {
      "ledger/reqs.cue": ledger("後の文"),
      "src/main.ts": main("cannot evaluate: Usage: whyline init | whyline check [--base <ref>]"),
      "src/a.ts": "export function kept(a: number) { return a + 1; }\nexport function grown(a: string, b = 1) { return a + b; }\n",
      "src/b.ts": input("BigIntStats"),
      "src/c.ts": 'export type Mark = "a b";\n',
      "apm/SKILL.md": "a\nb\n",
    },
  });
  rmSync(join(root, marker));
  gitOutput([...author, "commit", "-qam", "fixture"], { cwd: root });
  const run = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "summary-diff.ts"), ...args], { cwd: root, encoding: "utf8", timeout: 60_000 });
  const { status, stdout, stderr } = run("origin/main", "HEAD");
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /- 消したテストのファイル：0 件\n/);
  assert.match(stdout, /- なくなったもの：1 件\n {2}- src\/a\.ts の gone：/);
  assert.match(stdout, /- 変わったもの：4 件\n {2}- コマンド whyline check\n {2}- src\/a\.ts の grown\n {2}- src\/b\.ts の size\n {2}- src\/c\.ts の Mark\n/);
  assert.match(stdout, /^- .*grown\(a: string\): string;\n\+ .*grown\(a: string, b\?: number\): string;$/m);
  assert.match(stdout, /^- .*（Input は node:fs の Stats）\n\+ .*（Input は node:fs の BigIntStats）$/m);
  assert.match(stdout, /apm\/SKILL\.md（\+1 −0 行）/);
  assert.match(stdout, /- 実装待ちの印が外れた要件と仕様：1 件\n {2}- REQ-0001：後の文\n/);
  assert.match(stdout, /REQ-0001 の statement\n\n```diff\n- 前の文\n\+ 後の文\n```/);
  assert.doesNotMatch(stdout, /kept|比べられない/);
  const figure = run("origin/main", "HEAD", "--map").stdout;
  assert.deepEqual([...figure.matchAll(/<div class="level([^"]*)"><b>(.*?)<\/b>/g)].map(([, mark, name]) => name + mark),
    ["インターフェース touched", "動き touched", "検査", "要件と決定 touched"]);
  assert.deepEqual([...figure.matchAll(/src\/ の関数と型：\d+ 件/g)].map(([text]) => text), ["src/ の関数と型：1 件", "src/ の関数と型：3 件"]);
  assert.doesNotMatch(figure, /src\/a\.ts/);
  assert.match(figure, /この図にないファイル：1（src\/main\.ts）</);
  assert.match(figure, /変わらない（テストのファイル 1、検査の設定とコード 0）/);
  assert.match(figure, /実装待ちの印が外れたもの：1 件<\/b><small><span>REQ-0001<\/span>/);
  writeFileSync(join(root, "src/main.ts"), main("使い方を出さない"));
  gitOutput([...author, "commit", "-qam", "fixture"], { cwd: root });
  const unreadable = run("HEAD", "HEAD");
  assert.equal(unreadable.status, 1, unreadable.stdout);
  assert.match(unreadable.stdout, /## インターフェース\n\n\*\*比べられない\*\*：whyline の使い方を読めません/);
  assert.match(unreadable.stdout, /## 変わった要件と決定\n\n- 実装待ちの印が外れた要件と仕様：0 件/);
  const broken = run("HEAD", "HEAD", "--map");
  assert.equal(broken.status, 1, broken.stdout);
  assert.match(broken.stdout, /インターフェース<\/b><small>使う人が触れる所<\/small><div><b class="red">比べられない<\/b>：whyline の使い方を読めません/);
});
