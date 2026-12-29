import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { matchesPrefix, prefixesOf, readTable } from "../src/kernel/paths.ts";
import { bodyIds, definedIds, pullMessages } from "./body-check.ts";
import { createRepo } from "./issue-pr/output-diff.ts";
import { distribution } from "./kit/distribution.ts";

test("ID words follow #ID even next to Japanese, without partial or duplicate matches", async () => {
  const ids = await bodyIds("（REQ-t6kc）とREQ-t6kcの件。**DEC-y6f8**、[GROUP-0001](https://example.org)\n" +
    "GOAL-9bj3 VIEW-0001 REQ-12345 xREQ-1234 REQ-abcd_ REQ-abci REQ-abcl REQ-abco REQ-abcu REQ-ABCD BAD-1234");
  assert.deepEqual([...ids], ["REQ-t6kc", "DEC-y6f8", "GROUP-0001", "GOAL-9bj3", "VIEW-0001"]);
});

test("skip fenced, indented and inline code including nested backticks in lists and quotes", async () => {
  const ids = await bodyIds([
    "- `REQ-0001`・``REQ-0002 `例` `` と REQ-0003",
    "", "> ~~~cue", "> REQ-0004", "> ~~~", "",
    "    REQ-0005", "", "````md", "```", "REQ-0006", "```", "````",
    "REQ-0007 と ``REQ-0008", "REQ-0009``", "", "```", "REQ-0010",
  ].join("\r\n"));
  assert.deepEqual([...ids], ["REQ-0003", "REQ-0007"]);
  assert.deepEqual([...await bodyIds("閉じていない `REQ-0011")], ["REQ-0011"]);
});

const ledger = { entries: [
  { name: "new.cue", mode: 0o100644, object: { isTruncated: false, text:
    'nodes: "REQ-t6kc": {goal: "GOAL-1234"}\n// nodes: "REQ-2q76": {}\npending: "REQ-1111": true' } },
  { name: "note.md", mode: 0o100644, object: { isTruncated: false, text: 'nodes: "REQ-2222": {}' } },
] };
const views = { entries: [
  { name: "VIEW-8q3d.coupling.md", mode: 0o100644 }, { name: "VIEW-0001.link.md", mode: 0o120000 },
  { name: "VIEW-0002.md", mode: 0o100644 }, { name: "VIEW-0003.demo.md", mode: 0o040000 },
] };

test("count only node definitions and regular viewpoint filenames, never partial data", () => {
  assert.deepEqual([...definedIds({ ledger, views })], ["REQ-t6kc", "VIEW-8q3d"]);
  const truncated = structuredClone(ledger);
  truncated.entries[0].object.isTruncated = true;
  assert.throws(() => definedIds({ ledger: truncated, views: null }), /全文/);
  assert.throws(() => definedIds({ ledger: { entries: [] }, views: null }), /定義/);
});

function checker(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-body-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "repo");
  // Only origin/main has this CLI. The test commits carry route responses in their subjects.
  createRepo(cwd, { base: {
    "ledger/schema.cue": readFileSync("ledger/schema.cue", "utf8"),
    "package.json": '{"type":"module"}',
    "src/main.ts": `import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
assert.deepEqual(process.argv.slice(2), ["route", "--base", git("rev-parse", "HEAD^")]);
console.log(git("show", "-s", "--format=%s", "HEAD"));`,
  }, change: { "src/main.ts": 'throw new Error("PR code must not run");' } });
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=fixture", "-c",
    "user.email=fixture@example.invalid", ...args], { cwd, encoding: "utf8" }).trim();
  const baseRefOid = git("rev-parse", "HEAD");
  const pull = (kinds: unknown, body: string) => ({
    __typename: "PullRequest", body, baseRefOid,
    headRefOid: git("commit-tree", "HEAD^{tree}", "-p", baseRefOid, "-m", JSON.stringify({ kinds })),
  });
  const log = join(dir, "calls");
  writeFileSync(join(dir, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const { query, variables } = JSON.parse(fs.readFileSync(0, "utf8"));
if (!query.startsWith("query(")) process.exit(1);
if (query.includes("issueOrPullRequest") && (!query.includes("baseRefOid") || !query.includes("headRefOid"))) process.exit(1);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(variables) + "\\n");
const responses = JSON.parse(process.env.RESPONSES);
const repository = query.includes("issueOrPullRequest") ? responses.item : responses.files;
console.log(JSON.stringify({ data: { repository } }));`, { mode: 0o755 });
  const run = (args: string[], item: unknown) => {
    writeFileSync(log, "");
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "body-check.ts"), ...args], { cwd, encoding: "utf8",
      env: { ...process.env, PATH: [dir, dirname(process.execPath), process.env.PATH].join(delimiter),
        RESPONSES: JSON.stringify({ item: { issueOrPullRequest: item }, files: { ledger, views } }) },
    });
    assert.equal(result.status, 0, result.stderr);
    const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
    return { calls, output: result.stdout, warning: result.stderr };
  };
  return { run, pull };
}

test("the command reads the exact PR head or main for issues, and only warns even on errors", (t) => {
  const { run, pull: request } = checker(t);
  const paths = (ref: string) => ({ ledger: ref + ":ledger", views: ref + ":.apm/skills/design-viewpoints/viewpoints" });
  const item = request(["product"], "（REQ-t6kc） VIEW-0001 VIEW-0001 `VIEW-0002` VIEW-8q3d");
  const pull = run(["141"], item);
  assert.deepEqual(pull.calls, [{ number: 141 }, paths(item.headRefOid)]);
  assert.equal(pull.output, "変更の種類: 製品\n");
  assert.match(pull.warning, /警告.*VIEW-0001.*打ち間違い.*バッククォート/);
  assert.equal(pull.warning.trim().split("\n").length, 1);
  const issue = run(["42"], { __typename: "Issue", body: "REQ-2q76" });
  assert.equal(issue.output, "");
  assert.deepEqual(issue.calls, [{ number: 42 }, paths("refs/heads/main")]);
  assert.match(issue.warning, /警告.*REQ-2q76/);
  assert.deepEqual(run(["5"], { __typename: "Issue", body: "`REQ-0000`" }), { calls: [{ number: 5 }], output: "", warning: "" });
  assert.deepEqual(run(["--help"], null).calls, []);
  assert.match(run(["123"], null).warning, /確認できません/);
  const invalid = run(["141"], { __typename: "PullRequest", headRefOid: "main", body: "REQ-0001" });
  assert.deepEqual(invalid.calls, [{ number: 141 }]);
  assert.match(invalid.warning, /確認できません/);
});

function repositoryKinds() {
  const { kinds } = readTable(["ledger/schema.cue", "ledger/paths.cue"]);
  const rows = prefixesOf(kinds);
  const kindOf = (path: string) => rows.find(([prefix]) => matchesPrefix(path, prefix))?.[1] ?? "development";
  return { kinds, kindOf };
}

test("the schema has its own product entry and local skills keep the development default", () => {
  const { kinds } = repositoryKinds();
  assert.equal(kinds["ledger/"], "spec");
  assert.equal(kinds["ledger/schema.cue"], "product");
  assert.equal(kinds["apm/"], "product");
  assert.equal(kinds[".apm/"], undefined);
});

test("product rows match package.json files and the separately distributed apm/ skills", () => {
  const { kinds, kindOf } = repositoryKinds();
  const { sources: shipped } = distribution();
  // A shipped directory can already be covered by a parent, as src/template is by src/.
  for (const path of shipped) assert.equal(kindOf(path), "product", path);
  for (const [path, kind] of Object.entries(kinds)) {
    if (kind === "product") assert.ok(shipped.has(path), `unexpected product row: ${path}`);
  }
});

test("packed JavaScript and JSON map back to their sources", () => {
  const { sources } = distribution([{ path: "dist/main.js" }, { path: "dist/kernel/permissions.json" }]);
  assert.ok(sources.has("src/main.ts"));
  assert.ok(sources.has("src/kernel/permissions.json"));
});

test("a change to config/instruction-rules.cue alone still needs a decision", async () => {
  const { kindOf } = repositoryKinds();
  const kind = kindOf("config/instruction-rules.cue");
  assert.equal(kind, "development");
  assert.match((await pullMessages("", [kind])).warning ?? "", /本機能への取り込み/);
});

test("show all kinds from route and allow product, spec, mixed or empty changes without a decision", async () => {
  for (const [kinds, expected] of [
    [["product"], "製品"], [["spec"], "仕様"], [[], "なし"],
    [["product", "spec"], "製品・仕様"],
    [["product", "development"], "製品・開発"], [["spec", "development"], "仕様・開発"],
    [["product", "spec", "development"], "製品・仕様・開発"],
  ] as const) {
    assert.deepEqual(await pullMessages("", kinds), { summary: `変更の種類: ${expected}` });
  }
});

test("development alone needs a decision at the start of the section, outside comments and code", async () => {
  const check = (body: string) => pullMessages(body, ["development"]);
  const section = "## 本機能への取り込み\r\n<!-- 取り込む：#1 -->\r\n\r\n";
  for (const body of ["", readFileSync(".github/pull_request_template.md", "utf8"), "保留：#2",
    section + "あとで保留します\n取り込む：#1", section + "## 次の節\n保留：#2",
    "~~~md\n" + section + "取り込む：#1\n~~~", section + "> 取り込まない：例", section + "`保留`：#2"]) {
    const result = await check(body);
    assert.equal(result.summary, "変更の種類: 開発");
    assert.match(result.warning ?? "", /警告.*## 本機能への取り込み.*1 行.*取り込む：.*Issue.*M1〜M6.*取り込まない：理由.*保留：.*取り込み候補.*Issue/s);
  }
  for (const line of ["取り込む：#123", "取り込まない このリポジトリだけで使うため", "保留：#456"]) {
    assert.deepEqual(await check(section + line + "\n## 次の節"), { summary: "変更の種類: 開発" });
  }
});

test("a PR without IDs still reports its kinds and warns only for development alone", (t) => {
  const { run, pull } = checker(t);
  const dev = run(["7"], pull(["development"], ""));
  assert.deepEqual(dev.calls, [{ number: 7 }]);
  assert.equal(dev.output, "変更の種類: 開発\n");
  assert.match(dev.warning, /警告.*## 本機能への取り込み/);
  assert.deepEqual(run(["7"], pull(["spec", "development"], "")), {
    calls: [{ number: 7 }], output: "変更の種類: 仕様・開発\n", warning: "",
  });
});

test("a failed kind check neither assumes development nor suppresses undefined IDs", (t) => {
  const { run, pull } = checker(t);
  for (const item of [pull(undefined, "REQ-2q76"), pull(["unknown"], "REQ-2q76"),
    { ...pull(["development"], "REQ-2q76"), baseRefOid: "main" }]) {
    const result = run(["7"], item);
    assert.equal(result.output, "");
    assert.match(result.warning, /変更の種類を確認できません.*git fetch/);
    assert.match(result.warning, /警告.*REQ-2q76/);
    assert.doesNotMatch(result.warning, /本機能への取り込み/);
  }
});
