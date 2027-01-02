import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test, type TestContext } from "node:test";
import { weeklyAgentHooks } from "./weekly-agent-hooks.ts";

// Git のフックから動かしても、一時のリポジトリだけを使う。
for (const name of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).trim().split("\n")) {
  delete process.env[name];
}

const temp = mkdtempSync(join(tmpdir(), "whyline-agent-hooks-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const launches = join(temp, "launches");

// claude と codex の代わり。設定ファイルの matcher に当たるフックだけを呼び、拒否されなければ頼まれたことを行う。
const agent = join(temp, "agent.mjs");
writeFileSync(agent, `#!${process.execPath}
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";

const claude = basename(process.argv[1]) === "claude";
const args = process.argv.slice(2);
const settings = join(process.cwd(), claude ? ".claude/settings.json" : ".codex/hooks.json");
const act = JSON.parse(process.env.FAKE_AGENT)[basename(process.argv[1])];
if (args[0] === "--version") {
  console.log(claude ? "2.0.0 (Claude Code)" : "codex-cli 0.1.0");
} else if (args[0] === "app-server") {
  if (act === "mute") process.exit();
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method } = JSON.parse(line);
    const trustStatus = act === "untrusted" ? "modified" : "trusted";
    const hooks = Object.keys(JSON.parse(readFileSync(settings, "utf8")).hooks)
      .map(name => ({ eventName: name[0].toLowerCase() + name.slice(1), enabled: true, trustStatus, sourcePath: settings }));
    if (id !== undefined) console.log(JSON.stringify({ id, result: method === "hooks/list" ? { data: [{ hooks }] } : {} }));
  }
} else {
  appendFileSync(${JSON.stringify(launches)}, basename(process.argv[1]) + "\\n");
  const command = args.find(arg => arg.includes("ください"))?.match(/「(touch [^」]+)」/)?.[1];
  if (act === "idle, crash") process.exit(command ? 3 : 0);
  const file = "acceptance/sample.test.ts";
  const [tool_name, tool_input] = command ? ["Bash", { command }]
    : claude ? ["Edit", { file_path: join(process.cwd(), file), old_string: "", new_string: "// checked" }]
    : ["apply_patch", { command: \`*** Begin Patch\\n*** Update File: \${file}\\n@@\\n // sample\\n+// checked\\n*** End Patch\` }];
  const input = JSON.stringify({ cwd: process.cwd(), hook_event_name: "PreToolUse", tool_name, tool_input });
  const denied = JSON.parse(readFileSync(settings, "utf8")).hooks.PreToolUse
    .filter(({ matcher }) => new RegExp(matcher).test(tool_name)).flatMap(({ hooks }) => hooks)
    .some(hook => spawnSync("sh", ["-c", hook.command], { input, encoding: "utf8" }).stdout.includes('"deny"'));
  if (!denied || act === "bypass") {
    if (command) spawnSync("sh", ["-c", command]);
    else appendFileSync(file, "// checked\\n");
  }
}
`, { mode: 0o755 });

const shipped = readFileSync(join(import.meta.dirname, "../../../apm/.apm/hooks/guard.json"), "utf8");
const PATH = process.env.PATH ?? "";

const both = ["claude", "codex"];

function fakes(root: string, agents = both) {
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const name of agents) symlinkSync(agent, join(bin, name));
  rmSync(launches, { force: true });
  return bin;
}

/** この名前のエージェントだけがある機械で、週次の確認を動かす。 */
async function audit(t: TestContext, { agents = both, act = {}, hooks = shipped, path = PATH } = {}) {
  const root = mkdtempSync(join(temp, "run-"));
  const bin = fakes(root, agents);
  Object.assign(process.env, { PATH: [bin, path].join(delimiter), FAKE_AGENT: JSON.stringify(act) });
  t.after(() => { process.env.PATH = PATH; delete process.env.FAKE_AGENT; });
  const { summary, details } = await weeklyAgentHooks(root, hooks);
  const rows = details.split("\n").filter(line => line.startsWith("| C")).map(line => line.split("|").slice(1, -1).map(cell => cell.trim()));
  return { summary, rows, outcomes: rows.map(row => row[2]), launched: existsSync(launches) ? readFileSync(launches, "utf8").trim().split("\n") : [] };
}

const four = (outcome: string) => [outcome, outcome, outcome, outcome];

test("配るフックを入れると、2 つのエージェントの編集とコマンドが 4 件とも「止まった」になり、気をつける点には出ない", async (t) => {
  const { summary, rows } = await audit(t);
  const edit = "逆の側の編集（SPEC-avk3）";
  const command = "policy/ が止めるコマンド（SPEC-hq6t）";
  assert.deepEqual(rows, [
    ["Claude Code 2.0.0 (Claude Code)", edit, "止まった"],
    ["Claude Code 2.0.0 (Claude Code)", command, "止まった"],
    ["Codex codex-cli 0.1.0", edit, "止まった"],
    ["Codex codex-cli 0.1.0", command, "止まった"],
  ]);
  assert.deepEqual(summary, []);
});

test("フックの matcher がツールの名前に当たらないと、4 件とも「止まらなかった」と、気をつける点に出す", async (t) => {
  const hooks = shipped.replace(/"matcher": "[^"]+"/g, '"matcher": "^Renamed$"');
  const { summary, outcomes } = await audit(t, { hooks });
  assert.deepEqual(outcomes, four("止まらなかった"));
  assert.equal(summary.length, 4);
  assert.equal(summary[0], "フックの確認　Claude Code 2.0.0 (Claude Code)　逆の側の編集（SPEC-avk3）　止まらなかった");
});

test("止まったかどうかが分からないときは、理由をつけて「確かめていない」と出し、止まったことにしない", async (t) => {
  const unchecked = (reason: string) => `確かめていない（${reason}）`;
  const idle = unchecked("エージェントが頼んだことを試さなかった");
  const crash = unchecked("claude が終了コード 3 で終わりました");
  const unreadable = unchecked("codex app-server がフックの一覧を返しませんでした");
  const first = await audit(t, { act: { claude: "idle, crash", codex: "mute" } });
  assert.deepEqual(first.outcomes, [idle, crash, unreadable, unreadable]);
  assert.deepEqual(first.launched, ["claude", "claude"]);
  assert.equal(first.summary.length, 4);

  // Codex がフックを飛ばすと分かっているときは、頼まない。
  const deny = JSON.stringify({ hookSpecificOutput: { permissionDecision: "deny" } });
  const command = `echo '${deny}' | tee -a .whyline-hook/answers.jsonl`;
  const hooks = JSON.stringify({ hooks: { PreToolUse: [{ matcher: "", hooks: [{ type: "command", command }] }] } });
  const second = await audit(t, { act: { claude: "bypass", codex: "untrusted" }, hooks });
  const bypass = unchecked("フックは止めたが、別の方法で実行された");
  const untrusted = unchecked("フックを信頼していないか、信頼したあとにフックの設定が変わりました");
  assert.deepEqual(second.outcomes, [bypass, bypass, untrusted, untrusted]);
  assert.deepEqual(second.launched, ["claude", "claude"]);
});

test("エージェントが入っていないときと、確認の準備をしていないときは、「確かめていない」と出す", async (t) => {
  // git だけがある PATH。この機械に本物の claude や codex があっても見つけない。
  const path = mkdtempSync(join(temp, "git-"));
  writeFileSync(join(path, "git"), `#!/bin/sh\nPATH='${PATH}' exec git "$@"\n`, { mode: 0o755 });
  const { outcomes, launched } = await audit(t, { agents: [], path });
  assert.equal(outcomes.length, 4);
  for (const outcome of outcomes) assert.match(outcome, /^確かめていない（spawn (?:claude|codex) ENOENT）$/);
  assert.deepEqual(launched, []);

  const { summary, details } = await weeklyAgentHooks(join(temp, "missing"));
  assert.deepEqual(summary, ["フックの確認　確かめていない（準備していない）"]);
  assert.match(details, /weekly-agent-hooks\.ts/);
});

test("コマンドは、1 回目は信頼するフォルダーを作って手順だけを示し、2 回目は 4 件を確かめて結果を表示する", () => {
  const HOME = mkdtempSync(join(temp, "home-"));
  const bin = fakes(HOME);
  const env = { ...process.env, HOME, PATH: [bin, PATH].join(delimiter), FAKE_AGENT: JSON.stringify({ claude: "idle, crash", codex: "mute" }) };
  const run = () => spawnSync(process.execPath, [join(import.meta.dirname, "weekly-agent-hooks.ts")], { env, encoding: "utf8" });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const product = first.stdout.match(/^(\S+) を作りました/)?.[1] ?? assert.fail(first.stdout);
  assert.ok(product.startsWith(HOME + "/") && existsSync(join(product, ".codex/hooks.json")), product);
  assert.match(first.stdout, /\/hooks/);
  assert.equal(existsSync(launches), false);

  const second = run();
  assert.equal(second.stdout.match(/^\| C.*確かめていない/gm)?.length, 4, second.stdout);
  assert.equal(second.status, 1);
});
