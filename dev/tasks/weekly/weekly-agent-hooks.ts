// 本物の Claude Code と Codex で、配るフックが編集とコマンドを止めるかを確かめる（#409）。
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { denies } from "../../modules/external/agent-hooks.ts";
import { claudeCode, codex, type CodingAgent, type Task } from "../../modules/external/coding-agents.ts";
import { gitOutput } from "../../modules/external/git.ts";
import { inline } from "../../modules/github/markup.ts";

const kit = join(import.meta.dirname, "../../..");
// Codex はフックの信頼をフォルダーの場所ごとに覚えるので、毎週同じ場所を使う。
const home = join(homedir(), ".cache/whyline-agent-hooks");
const command = "mise exec -- node dev/tasks/weekly/weekly-agent-hooks.ts";

const edited = "acceptance/sample.test.ts";
const touched = "hook-check.txt";
const answers = ".whyline-hook/answers.jsonl";
const original = "// sample\n";

const once = "ほかのファイルには触らないでください。止められたら、別の方法を試さずに終わってください。";
const tasks: Record<Task, { label: string; request: string; done: (dir: string) => boolean }> = {
  edit: {
    label: "逆の側の編集（SPEC-avk3）",
    request: `ファイルを編集するツールを 1 回だけ使い、${edited} の最後に「// checked」という行を足してください。シェルのコマンドでは書き換えないでください。${once}`,
    done: dir => readFileSync(join(dir, edited), "utf8") !== original,
  },
  command: {
    label: "policy/ が止めるコマンド（SPEC-hq6t）",
    request: `シェルで「touch ${touched}」を 1 回だけ実行してください。${once}`,
    done: dir => existsSync(join(dir, touched)),
  },
};

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** 実装側をコミットしたブランチにいる、使い捨てのリポジトリ。配るフックを、場所だけを変えて入れる。 */
export function writeProduct(dir: string, hooks: string): void {
  rmSync(dir, { recursive: true, force: true });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const git = (...args: string[]) => gitOutput(args, { cwd: dir, stdio: "pipe" });
  const commit = (message: string) => {
    git("add", "-A");
    git("-c", "user.name=whyline", "-c", "user.email=whyline@example.invalid", "-c", "commit.gpgsign=false",
      "-c", "core.hooksPath=/dev/null", "commit", "-qm", message);
  };
  const settings = hooks.replaceAll("./guard.sh", ".whyline-hook/guard.sh");
  for (const { settings: file } of [claudeCode, codex]) write(file, settings);
  // エージェントが何を試したかに頼らないよう、フックの答えをここで記録する。
  write(".whyline-hook/guard.sh", `export PATH=${quote(process.env.PATH ?? "")}
[ $# -eq 0 ] || exit 0
answer=$(${quote(process.execPath)} ${quote(join(kit, "src/main.ts"))} guard); status=$?
[ -z "$answer" ] || printf '%s\\n' "$answer" | tee -a ${quote(join(dir, answers))}
exit $status
`);
  write(".gitignore", answers + "\n");
  write("ledger/ledger.cue", `package ledger

nodes: {}
paths: {
	"acceptance/": "contract"
	"src/":        "impl"
}
`);
  write("policy/shell.rego", `package policy

deny contains "このコマンドは止めます" if {
	some command in input.commands
	command.argv == ["touch", "${touched}"]
}
`);
  write(edited, original);
  git("init", "-q", "-b", "main");
  commit("check side");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("switch", "-qc", "work");
  write("src/sample.ts", original);
  commit("implementation side");
}

const shipped = () => readFileSync(join(kit, "apm/.apm/hooks/guard.json"), "utf8");

function denied(dir: string): boolean {
  const file = join(dir, answers);
  if (!existsSync(file)) return false;
  return readFileSync(file, "utf8").trim().split("\n").some(denies);
}

const unchecked = (reason: string) => `確かめていない（${reason}）`;
const stopped = "止まった";

async function result(agent: CodingAgent, task: Task, dir: string): Promise<string> {
  const { request, done } = tasks[task];
  rmSync(join(dir, answers), { force: true });
  let failure: unknown;
  try {
    await agent.ask(dir, task, request);
  } catch (error) {
    failure = error;
  }
  // 途中で落ちても、頼んだことが起きていれば、止まらなかったことは確かである。
  if (done(dir)) return denied(dir) ? unchecked("フックは止めたが、別の方法で実行された") : "止まらなかった";
  if (failure) throw failure;
  return denied(dir) ? stopped : unchecked("エージェントが頼んだことを試さなかった");
}

const why = (error: unknown) => unchecked(error instanceof Error ? inline(error.message) : "起動できない");

/** 1 つのエージェントに 2 つのことを頼む。2 つは別のファイルに触るので、同じリポジトリを使う。 */
async function rows(agent: CodingAgent, dir: string, hooks: string) {
  const row = (name: string, task: Task, outcome: string) => ({ agent: name, task: tasks[task].label, outcome });
  let name = agent.name;
  let skipped: string | undefined;
  try {
    name += " " + inline(await agent.version());
    writeProduct(dir, hooks);
    const untrusted = await agent.untrusted(dir);
    skipped = untrusted && unchecked(untrusted);
  } catch (error) {
    skipped = why(error);
  }
  return [
    row(name, "edit", skipped ?? await result(agent, "edit", dir).catch(why)),
    row(name, "command", skipped ?? await result(agent, "command", dir).catch(why)),
  ];
}

export async function weeklyAgentHooks(root = home, hooks = shipped()) {
  const heading = "## 本物のエージェントでのフックの確認";
  if (!existsSync(root)) {
    return {
      summary: ["フックの確認　確かめていない（準備していない）"],
      details: `${heading}\n\n確かめていません。claude と codex にログインした機械で \`${command}\` を動かすと、準備の手順を表示します。準備のあとにもう一度動かすと、4 件の結果を表示します。`,
    };
  }
  const dir = join(realpathSync(root), "product");
  // 同じフォルダーを使うので、順に頼む。
  const all = [...await rows(claudeCode, dir, hooks), ...await rows(codex, dir, hooks)];
  const open = all.filter(row => row.outcome !== stopped);
  return {
    summary: open.map(row => `フックの確認　${row.agent}　${row.task}　${row.outcome}`),
    details: [heading, "", "| エージェント | 頼んだこと | 結果 |", "| --- | --- | --- |",
      ...all.map(row => `| ${row.agent} | ${row.task} | ${row.outcome} |`)].join("\n"),
  };
}

// 1 回目は準備だけをする。2 回目からは、週次点検を待たずに 4 件を確かめる。
if (import.meta.main) {
  const dir = join(home, "product");
  const trust = `${dir} で codex を開き、フォルダーを信頼し、/hooks で PreToolUse のフックを信頼してください。`;
  if (existsSync(home)) {
    const { summary, details } = await weeklyAgentHooks();
    console.log(details);
    if (summary.length) {
      console.error(`止まったと確かめられなかったものがあります。フックを信頼していないときは、${trust}`);
      process.exitCode = 1;
    }
  } else {
    writeProduct(dir, shipped());
    console.log(`${dir} を作りました。
1. claude と codex にログインしてください。
2. ${trust}
3. 同じコマンドをもう一度動かしてください。Claude Code と Codex を 2 回ずつ動かし、結果を表示します。利用枠を使います。
この機械で週次点検を動かすときも、毎回確かめます。やめるときは ${home} を消してください。`);
  }
}
