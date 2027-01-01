import { readCue } from "../external/cue.ts";

/** GitHub の検査が読む 2 つのファイル。どちらも同じなら、動くタスクも同じになる。 */
export const checkTaskFiles = [".github/workflows/check.yml", "mise.toml"] as const;

type Job = { strategy?: { matrix?: Record<string, unknown> }; steps?: { run?: string }[] };
type Task = { run?: string | string[]; depends?: string | string[] };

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
  const seen = new Set<string>();
  const add = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    if (!Object.hasOwn(tasks, name)) throw new Error("mise.toml に " + name + " がないため、GitHub で動く検査を確認できません。");
    const task = tasks[name];
    const { run, depends } = typeof task === "string" ? { run: task } : task;
    const commands = list(run).map(line => line.replace(/\{\{\s*vars\.([\w-]+)\s*\}\}/g, (text, key: string) => vars[key] ?? text));
    if (commands.length) found.set(name, commands.join("\n"));
    for (const next of list(depends)) add(next);
  };
  for (const job of Object.values(jobs)) for (const name of started(job)) add(name);
  return found;
}
