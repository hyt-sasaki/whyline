import { readCue } from "../external/cue.ts";

/** GitHub の検査が読む 2 つのファイル。どちらも同じなら、動くタスクも同じになる。 */
export const checkTaskFiles = [".github/workflows/check.yml", "mise.toml"] as const;

type Job = { uses?: string; strategy?: { matrix?: Record<string, unknown> }; steps?: { run?: string }[] };
type Task = { run?: string | string[]; depends?: string | string[] };

const list = <T>(value: T | T[] | undefined) => value === undefined ? [] : Array.isArray(value) ? value : [value];
// run と depends のほかは、何を動かすかに関わらない。
const readableKeys = new Set(["run", "depends", "description", "wait_for", "skip_if"]);

// 読み飛ばすと、増えた検査を「増えていない」と取り違える。読める書き方だけを決め、ほかは止める。
const unreadable = (place: string, found: string, forms: string) => new Error(`GitHub で動く検査を ${place} から読み取れません：${found}\n`
  + `読める書き方は、${forms}です。この書き方に直すか、dev/github/check-tasks.ts で読めるようにしてください。`);
// ほかのジョブの結果を比べる 1 行は、検査を動かさない。
const isCondition = (line: string) => /^\[\[ .* \]\]$/.test(line.trim());
const readCommand = (line: string, matrix: Record<string, unknown> = {}) => {
  const [, key, name] = /^mise run (?:\$\{\{\s*matrix\.([\w-]+)\s*\}\}|([\w:.-]+))$/.exec(line.trim()) ?? [];
  if (name) return [name];
  const names = list(matrix[key]).map(String);
  // include と exclude は、並べた名前を足し引きする。
  if (!names.length || "include" in matrix || "exclude" in matrix) {
    throw unreadable("check.yml", line.trim(), "1 行に `mise run <名前>` か `mise run ${{ matrix.<キー> }}` だけを書き、matrix.<キー> に名前を並べる形");
  }
  return names;
};

/** GitHub の検査で動くタスクの名前と、動かすコマンド。 */
export function checkTasks(workflow: string | undefined, mise: string | undefined): Map<string, string> {
  const found = new Map<string, string>();
  if (workflow === undefined || mise === undefined) return found;
  const read = (type: string, input: string) => readCue([type, "-", "--out", "json"], { input });
  const { jobs } = read("yaml:", workflow) as { jobs: Record<string, Job> };
  const { tasks = {}, vars = {} } = read("toml:", mise) as { tasks?: Record<string, string | Task>; vars?: Record<string, string> };
  const seen = new Set<string>();
  const add = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    if (!Object.hasOwn(tasks, name)) throw new Error("mise.toml に " + name + " がないため、GitHub で動く検査を確認できません。");
    const task = tasks[name];
    const { run, depends, ...others }: Task = typeof task === "string" ? { run: task } : task;
    const [commands, next] = [list(run), list(depends)];
    const unknown = Object.keys(others).find(key => !readableKeys.has(key));
    // ほかのタスクを run から動かすと、そのタスクが変わっても気づけない。
    if (unknown || [...commands, ...next].some(text => typeof text !== "string") || commands.some(text => /(?<![\w-])mise\s/.test(text))
      || run === undefined && depends === undefined) {
      throw unreadable("mise.toml", `${name} の ${unknown ?? "run か depends"}`, "run にコマンドを、depends にほかのタスクの名前を書く形");
    }
    if (commands.length) {
      found.set(name, commands.join("\n").replace(/\{\{\s*vars\.([\w-]+)\s*\}\}/g, (text, key: string) => vars[key] ?? text));
    }
    for (const other of next) add(other);
  };
  for (const { uses, strategy, steps } of Object.values(jobs)) {
    if (uses) throw unreadable("check.yml", "uses: " + uses, "ジョブに steps を書く形");
    for (const { run = "" } of list(steps)) for (const line of run.split("\n").filter(line => line.trim() && !isCondition(line))) {
      for (const name of readCommand(line, strategy?.matrix)) add(name);
    }
  }
  return found;
}
