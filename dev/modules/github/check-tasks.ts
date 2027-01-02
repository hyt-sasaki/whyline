import { readCue } from "../external/cue.ts";

/** GitHub の検査が読む 2 つのファイル。どちらも同じなら、動くタスクも同じになる。 */
export const checkTaskFiles = [".github/workflows/check.yml", "mise.toml"] as const;

type Step = { if?: unknown; uses?: string; run?: string };
type Job = { if?: unknown; needs?: string | string[]; strategy?: { matrix?: Record<string, unknown> }; steps?: Step[] };
type Task = { run?: string | string[]; depends?: string | string[] };

const list = <T>(value: T | T[] | undefined) => value === undefined ? [] : Array.isArray(value) ? value : [value];
// ここにないキーは、何を動かすか、動かすかどうかを変えるかもしれない。
const readableKeys = {
  task: ["run", "depends", "description", "wait_for", "skip_if"],
  job: ["if", "needs", "strategy", "steps", "name", "runs-on", "timeout-minutes", "env", "permissions"],
  step: ["if", "run", "uses", "name", "id", "with", "env"],
};
const unknownKey = (type: keyof typeof readableKeys, value: object) => Object.keys(value).find(key => !readableKeys[type].includes(key));

// 読み飛ばすと、増えた検査を「増えていない」と取り違える。読める書き方だけを決め、ほかは止める。
const unreadable = (place: string, found: string, forms: string) => new Error(`GitHub で動く検査を ${place} から読み取れません：${found}\n`
  + `読める書き方は、${forms}です。この書き方に直すか、dev/modules/github/check-tasks.ts で読めるようにしてください。`);
// ほかのジョブの結果を比べるだけの 1 行は、検査を動かさない。
const isCondition = (line: string) => /^\[\[ .* \]\]$/.test(line.trim()) && !/&&|\|\||;|\$\(|`/.test(line);
const readCommand = (line: string, matrix: Record<string, unknown> = {}) => {
  const [, key, name] = /^mise run (?:\$\{\{\s*matrix\.([\w-]+)\s*\}\}|([\w:.-]+))$/.exec(line.trim()) ?? [];
  if (name) return [name];
  const names = list(matrix[key]).map(String);
  // include と exclude は名前を足し引きし、ほかのキーは同じ名前を何度も動かす。
  if (!names.length || Object.keys(matrix).length !== 1) {
    throw unreadable("check.yml", line.trim(), "1 行に `mise run <名前>` か `mise run ${{ matrix.<キー> }}` だけを書き、matrix.<キー> に名前を並べる形");
  }
  return names;
};

/** GitHub の検査で動くタスクの名前ごとに、動かすコマンドと、動かす条件（ジョブとステップの if）。 */
export function checkTasks(workflow: string | undefined, mise: string | undefined): Map<string, { command: string; when: string }> {
  const found = new Map<string, { command: string; when: string }>();
  if (workflow === undefined || mise === undefined) return found;
  const read = (type: string, input: string) => readCue([type, "-", "--out", "json"], { input });
  const { jobs } = read("yaml:", workflow) as { jobs: Record<string, Job> };
  const started: [name: string, when: string][] = [];
  // needs のジョブが動かなければ、そのジョブも動かない。
  const jobWhen = (name: string): unknown[] => [jobs[name].if, ...list(jobs[name].needs).map(jobWhen)];
  for (const [id, job] of Object.entries(jobs)) {
    const wrong = unknownKey("job", job);
    if (wrong) throw unreadable("check.yml", `${id} の ${wrong}`, `ジョブに ${readableKeys.job.join("、")} だけを書く形`);
    for (const step of list(job.steps)) {
      const wrong = unknownKey("step", step) ?? (step.uses?.startsWith(".") ? "uses: " + step.uses : undefined);
      if (wrong) throw unreadable("check.yml", `${id} のステップの ${wrong}`, `ステップに ${readableKeys.step.join("、")} だけを書き、uses にほかのリポジトリのものを書く形`);
      for (const line of (step.run ?? "").split("\n").filter(line => line.trim() && !isCondition(line))) {
        for (const name of readCommand(line, job.strategy?.matrix)) started.push([name, JSON.stringify([step.if, jobWhen(id)])]);
      }
    }
  }
  const { tasks = {}, vars = {} } = read("toml:", mise) as { tasks?: Record<string, string | Task>; vars?: Record<string, string> };
  const seen = new Set<string>();
  const add = (name: string, when: string) => {
    if (seen.has(name + "\0" + when)) return;
    seen.add(name + "\0" + when);
    if (!Object.hasOwn(tasks, name)) throw new Error("mise.toml に " + name + " がないため、GitHub で動く検査を確認できません。");
    const task = tasks[name];
    const { run, depends, ...others }: Task = typeof task === "string" ? { run: task } : task;
    const unknown = unknownKey("task", others);
    const [commands, next] = [list(run), list(depends)];
    // ほかのタスクを run から動かすと、そのタスクが変わっても気づけない。
    if (unknown || [...commands, ...next].some(text => typeof text !== "string") || commands.some(text => /(?<![\w-])mise\s/.test(text))
      || run === undefined && depends === undefined) {
      throw unreadable("mise.toml", `${name} の ${unknown ?? "run か depends"}`, "run にコマンドを、depends にほかのタスクの名前を書く形");
    }
    if (commands.length) {
      const command = commands.join("\n").replace(/\{\{\s*vars\.([\w-]+)\s*\}\}/g, (text, key: string) => vars[key] ?? text);
      // 同じタスクを何か所からも動かすときは、どれかの条件が変われば違いが出るようにする。
      found.set(name, { command, when: [...found.get(name)?.when.split("\n") ?? [], when].sort().join("\n") });
    }
    for (const other of next) add(other, when);
  };
  for (const [name, when] of started) add(name, when);
  return found;
}
