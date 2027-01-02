// REQ-x7kd：AI エージェントがファイルを編集したあとに、フックが whyline check を動かし、違反と直し方を知らせる。
// 編集はもう済んでいるので、知らせるだけで止めない。止める合図（終了コード 2 と、答えの decision）は使わない。
// どちらのエージェントも、終了コード 0 のときに、標準出力の additionalContext を読む。
// フックがどう whyline check を動かすかは、ここでは決めない。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { hookAnswer } from "../dev/modules/external/agent-hooks.ts";
import { AGENTS, hooksFor, runHook } from "./edit-hook.ts";
import { GOAL, check, decides, kitCopy, ledger, pathWithoutCue, violations } from "../test-support/run.ts";
import { inTime } from "../test-support/hook-in-time.ts";
import { LATE } from "../src/external/agent-hook.ts";

// これより長いと、Claude Code は全文をファイルに移し、初めの部分だけをエージェントに見せる。
const LIMIT_CHARS = 10_000;

const EDIT_TOOLS = AGENTS.flatMap(({ settings, edits }) => edits.map((tool) => ({ settings, tool })));
const ONE_TOOL_PER_AGENT = AGENTS.map(({ settings, edits: [tool] }) => ({ settings, tool }));

// whyline のリポジトリの複製。どの test も使い回し、変えた test が終わりに元へ戻す。
// 実装待ちにしたルール（REQ-f8py：受け入れテストのない要件を見つける）に当たる要件を 1 つ入れておく。
// 実装待ちのルールが見つけたものは、違反ではないので、どの場面でもエージェントに知らせない。
const kit = kitCopy(undefined, GOAL, `pending: "REQ-f8py": true`, reqWithoutTest("REQ-zzzz"));
// 完了した GOAL の要件を実装待ちにすると違反になる（SPEC-7hcx）。複製では、完了した GOAL を進行中に戻す。
const goals = join(kit, "ledger/goals.cue");
writeFileSync(goals, readFileSync(goals, "utf8").replaceAll('"done"', '"active"'));

// フックは、ツールの準備が済んでいないシェルで動くことが多い。mise はあるが、node と cue はない。
const PATH_WITH_ONLY_MISE = pathWithoutCue("mise", "sh", "readlink");

test("フックは、ファイルを編集するツールのあとにだけ、1 つ動く", () => {
  for (const { settings, edits, others } of AGENTS) {
    for (const tool of edits) assert.equal(hooksFor(settings, tool).length, 1, `${settings} の ${tool}`);
    for (const tool of others) assert.equal(hooksFor(settings, tool).length, 0, `${settings} の ${tool}`);
  }
});

test("違反がなければ、実装待ちがあっても、何も出さない", () => {
  for (const edited of EDIT_TOOLS) {
    assert.deepEqual(afterEdit(edited), { status: 0, stdout: "", stderr: "" }, edited.tool);
  }
});

test("編集で違反ができたら、すべての違反の場所、内容、直し方を知らせる", async (t) => {
  const cases = [
    {
      name: "存在しない ID を参照している",
      body: ledger(danglingReq("REQ-zzz0"), danglingReq("REQ-zzz1")),
      notToTell: ["REQ-zzzz"],
    },
    {
      name: "定義ファイルの形が合わない",
      body: ledger(`nodes: "REQ-zzz0": {kind: "Req", goal: 1}`),
      notToTell: [], // 形が合わないうちは、ほかのルールを調べない。
    },
  ];
  for (const { name, body, notToTell } of cases) {
    await t.test(name, (t) => {
      const { broken, pending } = breakLedger(t, body);
      assert.deepEqual(pending.map(({ id }) => id), notToTell);
      const told = [
        ...EDIT_TOOLS.map((edited) => assertTold(afterEdit(edited))),
        ...ONE_TOOL_PER_AGENT.map((edited) => assertTold(afterEdit(edited, { PATH: PATH_WITH_ONLY_MISE }))),
      ];

      for (const text of told) {
        for (const { id, message, fix } of broken) {
          for (const part of [id, message, fix]) assert.ok(includes(text, part), `${part} がない：\n${text}`);
        }
        for (const { message } of pending) assert.ok(!includes(text, message), `実装待ちは知らせない：\n${text}`);
      }
    });
  }
});

test("違反が多すぎて全部は知らせられないときは、一部の違反と全体の件数を知らせる", (t) => {
  const { broken } = breakLedger(t, ledger(...reqIds(200).map(danglingReq)));
  assert.ok(JSON.stringify(broken).length > LIMIT_CHARS);

  for (const edited of ONE_TOOL_PER_AGENT) {
    const text = assertTold(afterEdit(edited));
    assert.ok(broken.some(({ message, fix }) => text.includes(message) && text.includes(fix)), text);
    assert.match(text, new RegExp(`\\b${broken.length}\\b|${broken.length} ?件`), `${broken.length} 件あると知らせるはず`);
  }
});

test("比べる main がなくて確認できないときは、違反とは言わず、理由を標準エラーに出す", (t) => {
  hideMain(t);

  for (const edited of ONE_TOOL_PER_AGENT) {
    const { status, stdout, stderr } = afterEdit(edited);
    assert.deepEqual({ status, stdout }, { status: 1, stdout: "" }, stderr);
    assert.notEqual(stderr.trim(), "", `${edited.tool} のあとに理由を出すはず`);
  }
});

// ---- 準備と読み取り ----

type Answer = { status: number | null; stdout: string; stderr: string };

/** エージェントが編集したあとと同じ形で、設定ファイルのフックを動かす。 */
function afterEdit({ settings, tool }: { settings: string; tool: string }, env: { PATH?: string } = {}): Answer {
  const [command] = hooksFor(settings, tool);
  assert.ok(command, `${settings} に ${tool} のあとのフックがない`);
  const { status, stdout, stderr } = inTime(LATE, () => runHook(kit, command, tool, "ledger/broken.cue", env));
  return { status, stdout, stderr };
}

/** 止めずに知らせたことを確かめ、エージェントに届く文を返す。 */
function assertTold({ status, stdout, stderr }: Answer): string {
  assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
  assert.notEqual(stdout, "", "違反を知らせるはず");
  const { hookSpecificOutput: { additionalContext, ...inner }, ...outer } = hookAnswer(stdout);
  assert.deepEqual({ inner, outer }, { inner: { hookEventName: "PostToolUse" }, outer: {} }, "知らせるほかに、何も指示しない");
  assert.ok(additionalContext !== undefined && additionalContext.length <= LIMIT_CHARS, `${additionalContext?.length} 文字ある`);
  return additionalContext;
}

/** 文にそのまま、または JSON の文字列として入っているか。 */
const includes = (text: string, part: string) => text.includes(part) || text.includes(JSON.stringify(part).slice(1, -1));

/** 定義ファイルを 1 つ足して壊し、whyline check が見つけるものを返す。test の終わりに消す。 */
function breakLedger(t: TestContext, body: string) {
  const file = join(kit, "ledger/broken.cue");
  t.after(() => rmSync(file, { force: true }));
  writeFileSync(file, body);
  const findings = violations(check(kit, {}, kit));
  const broken = findings.filter(({ verdict }) => verdict === "violation");
  assert.ok(broken.length > 0, "違反ができるはず");
  return { broken, pending: findings.filter(({ verdict }) => verdict === "pending") };
}

/** 受け入れテストがない要件。 */
function reqWithoutTest(id: string): string {
  return `nodes: "${id}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test", category: "function"}\n${decides(id)}`;
}

/** 存在しない GOAL を参照する要件。 */
const danglingReq = (id: string) =>
  `nodes: "${id}": {kind: "Req", goal: "GOAL-zzzz", statement: "s", verify: "manual", category: "function"}`;

function reqIds(count: number): string[] {
  const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
  return Array.from({ length: count }, (_, i) => `REQ-zz${alphabet[i >> 5]}${alphabet[i & 31]}`);
}

/** main を指す名前を消す。test の終わりに戻す。 */
function hideMain(t: TestContext): void {
  const git = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync("git", args, { cwd: kit, encoding: "utf8" });
    assert.equal(status, 0, stderr);
    return stdout.trim();
  };
  for (const ref of ["refs/remotes/origin/main", "refs/heads/main"]) {
    const commit = git("rev-parse", ref);
    t.after(() => git("update-ref", ref, commit));
    git("update-ref", "-d", ref);
  }
}
