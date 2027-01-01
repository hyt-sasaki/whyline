import { readCue } from "../external/cue.ts";

/** GitHub の検査が読む 2 つのファイル。どちらも同じなら、動くタスクも同じになる。 */
export const checkTaskFiles = [".github/workflows/check.yml", "mise.toml"] as const;

type Job = { strategy?: { matrix?: Record<string, unknown> }; steps?: { run?: string }[] };
// run の中からも、{ task = "…" } や { tasks = ["…"] } の形でほかのタスクを動かせる。
type Step = string | { task?: string; tasks?: string[] };
type Task = { run?: Step | Step[]; file?: string; depends?: string | string[]; depends_post?: string | string[] };

const list = <T>(value: T | T[] | undefined) => value === undefined ? [] : Array.isArray(value) ? value : [value];

// 1 つのジョブの定義で複数のタスクを動かすときは、matrix に並べた名前の数だけ動く。
function started({ strategy, steps }: Job): string[] {
  return list(steps).flatMap(({ run = "" }) => [...run.matchAll(/\bmise run (?:\$\{\{\s*matrix\.([\w-]+)\s*\}\}|(\S+))/g)])
    .flatMap(([, key, name]) => {
      if (name) return name;
      const names = list(strategy?.matrix?.[key]).map(String);
      if (!names.length) throw new Error("check.yml の matrix." + key + " から、GitHub で動く検査を読み取れません。");
      return names;
    });
}

/** GitHub の検査で動くタスクの名前と、動かすコマンド。読めない書き方は、動かないと取り違えないように例外にする。 */
export function checkTasks(workflow: string | undefined, mise: string | undefined): Map<string, string> {
  const found = new Map<string, string>();
  if (workflow === undefined || mise === undefined) return found;
  const read = (type: string, input: string) => readCue([type, "-", "--out", "json"], { input });
  const { jobs } = read("yaml:", workflow) as { jobs: Record<string, Job> };
  const { tasks = {}, vars = {} } = read("toml:", mise) as { tasks?: Record<string, string | Task>; vars?: Record<string, string> };
  const taskOf = (name: string): Task => {
    if (!Object.hasOwn(tasks, name)) throw new Error("mise.toml に " + name + " がないため、GitHub で動く検査を確認できません。");
    const task = tasks[name];
    return typeof task === "string" ? { run: task } : task;
  };
  const seen = new Set<string>();
  const add = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    const next: string[] = [];
    // run の中のタスクは、親の時間を測ると一緒に動く。一覧に入れると 2 回数えるので、コマンドだけを親に含める。
    // depends と depends_post のタスクは、測るときに動かないので一覧に入れる。
    const commandsOf = (name: string, parents: string[]): string[] => {
      const { run, file, depends, depends_post } = taskOf(name);
      if ([run, file, depends, depends_post].every(way => way === undefined)) throw new Error("mise.toml の " + name + " が動かすものを読み取れません。");
      next.push(...list(depends), ...list(depends_post));
      return [...file ? ["file: " + file] : [], ...list(run).flatMap(step => typeof step === "string"
        ? step.replace(/\{\{\s*vars\.([\w-]+)\s*\}\}/g, (text, key: string) => vars[key] ?? text)
        : [...list(step.task), ...list(step.tasks)].filter(child => !parents.includes(child))
          .flatMap(child => commandsOf(child, [...parents, child])))];
    };
    const commands = commandsOf(name, [name]);
    if (commands.length) found.set(name, commands.join("\n"));
    for (const other of next) add(other);
  };
  for (const job of Object.values(jobs)) for (const name of started(job)) add(name);
  return found;
}
