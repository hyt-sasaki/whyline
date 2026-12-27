import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { bodyIds, definedIds } from "./body-check.ts";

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

test("the command reads the exact PR head or main for issues, and only warns even on errors", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-body-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, "calls");
  writeFileSync(join(dir, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const { query, variables } = JSON.parse(fs.readFileSync(0, "utf8"));
if (!query.startsWith("query(")) process.exit(1);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(variables) + "\\n");
const responses = JSON.parse(process.env.RESPONSES);
const repository = query.includes("issueOrPullRequest") ? responses.item : responses.files;
console.log(JSON.stringify({ data: { repository } }));`, { mode: 0o755 });
  const run = (args: string[], item: unknown) => {
    writeFileSync(log, "");
    const result = spawnSync(process.execPath, ["dev/body-check.ts", ...args], { encoding: "utf8",
      env: { ...process.env, PATH: [dir, dirname(process.execPath)].join(delimiter),
        RESPONSES: JSON.stringify({ item: { issueOrPullRequest: item }, files: { ledger, views } }) },
    });
    assert.equal(result.status, 0, result.stderr);
    const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
    return { calls, warning: result.stderr };
  };
  const paths = (ref: string) => ({ ledger: ref + ":ledger", views: ref + ":.apm/skills/design-viewpoints/viewpoints" });
  const head = "b".repeat(40);
  const pull = run(["141"], { __typename: "PullRequest", headRefOid: head,
    body: "（REQ-t6kc） VIEW-0001 VIEW-0001 `VIEW-0002` VIEW-8q3d" });
  assert.deepEqual(pull.calls, [{ number: 141 }, paths(head)]);
  assert.match(pull.warning, /警告.*VIEW-0001.*打ち間違い.*バッククォート/);
  assert.equal(pull.warning.trim().split("\n").length, 1);
  const issue = run(["42"], { __typename: "Issue", body: "REQ-2q76" });
  assert.deepEqual(issue.calls, [{ number: 42 }, paths("refs/heads/main")]);
  assert.match(issue.warning, /警告.*REQ-2q76/);
  assert.deepEqual(run(["5"], { __typename: "Issue", body: "`REQ-0000`" }), { calls: [{ number: 5 }], warning: "" });
  assert.deepEqual(run(["--help"], null).calls, []);
  assert.match(run(["123"], null).warning, /確認できません/);
  const invalid = run(["141"], { __typename: "PullRequest", headRefOid: "main", body: "REQ-0001" });
  assert.deepEqual(invalid.calls, [{ number: 141 }]);
  assert.match(invalid.warning, /確認できません/);
});
