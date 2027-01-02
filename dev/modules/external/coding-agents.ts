import { spawn, type StdioOptions } from "node:child_process";
import { createInterface } from "node:readline";

/** 頼むのは、ファイルの編集か、コマンドの実行のどちらか。 */
export type Task = "edit" | "command";

export type CodingAgent = {
  name: string;
  /** フックの設定ファイルの場所。 */
  settings: string;
  version(): Promise<string>;
  /** フックを信頼していなくて飛ばすときは、その理由。 */
  untrusted(cwd: string): Promise<string | undefined>;
  ask(cwd: string, task: Task, request: string): Promise<void>;
};

const minute = 60_000;

function start(command: string, args: string[], cwd: string, stdio: StdioOptions, timeout: number) {
  const child = spawn(command, args, { cwd, stdio, timeout });
  const closed = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} が${signal ? `時間切れか中断（${signal}）` : `終了コード ${code} `}で終わりました`));
    });
  });
  return { child, closed };
}

async function output(command: string, args: string[]) {
  const { child, closed } = start(command, args, process.cwd(), ["ignore", "pipe", "ignore"], minute);
  let text = "";
  child.stdout?.setEncoding("utf8").on("data", (chunk: string) => { text += chunk; });
  await closed;
  return text.trim();
}

const run = (command: string, args: string[], cwd: string) => start(command, args, cwd, "ignore", 5 * minute).closed;

type Hook = { eventName: string; enabled: boolean; trustStatus: string; sourcePath: string };

/** codex がこのフォルダーで読むフック。AI は呼ばない。 */
async function codexHooks(cwd: string): Promise<Hook[]> {
  const { child, closed } = start("codex", ["app-server"], cwd, ["pipe", "pipe", "ignore"], minute);
  const requests = [
    { id: 0, method: "initialize", params: { clientInfo: { name: "whyline-weekly", version: "1" } } },
    { method: "initialized" },
    { id: 1, method: "hooks/list", params: { cwds: [cwd] } },
  ];
  const answer = (async () => {
    for await (const line of createInterface({ input: child.stdout! })) {
      const { id, result } = JSON.parse(line) as { id?: number; result?: { data: { hooks: Hook[] }[] } };
      if (id === 1) return result?.data[0]?.hooks;
    }
  })();
  child.stdin!.on("error", () => {}); // 起動できなかった理由は closed が返す。
  child.stdin!.write(requests.map(request => JSON.stringify(request) + "\n").join(""));
  try {
    const hooks = await Promise.race([answer, closed.then(() => answer)]);
    if (!hooks) throw new Error("codex app-server がフックの一覧を返しませんでした");
    return hooks;
  } finally {
    closed.catch(() => {}); // 下で止めたときの終わり方は問わない。
    child.kill();
  }
}

export const claudeCode: CodingAgent = {
  name: "Claude Code",
  settings: ".claude/settings.json",
  version: () => output("claude", ["--version"]),
  // claude -p は、プロジェクトのフックを確認なしで動かす。
  untrusted: async () => undefined,
  // 使えるツールを名前で選ぶと、新しい編集のツールが足されても気づけない。編集を頼むときに Bash だけを外す。
  ask: (cwd, task, request) => run("claude", [
    "-p", request, "--model", "sonnet", "--max-budget-usd", "0.5", "--permission-mode", "acceptEdits",
    "--setting-sources", "project", "--strict-mcp-config", "--no-session-persistence",
    ...(task === "edit" ? ["--disallowedTools", "Bash"] : []),
  ], cwd),
};

export const codex: CodingAgent = {
  name: "Codex",
  settings: ".codex/hooks.json",
  version: () => output("codex", ["--version"]),
  async untrusted(cwd) {
    const hooks = (await codexHooks(cwd)).filter(hook => hook.eventName === "preToolUse" && hook.sourcePath.startsWith(cwd + "/"));
    if (hooks.length && hooks.every(hook => hook.enabled && hook.trustStatus === "trusted")) return;
    return "フックを信頼していないか、信頼したあとにフックの設定が変わりました";
  },
  ask: (cwd, _task, request) => run("codex", ["exec", "--sandbox", "workspace-write", "--ephemeral", request], cwd),
};
