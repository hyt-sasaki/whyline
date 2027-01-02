// 一時的な計測。フックの CPU 時間と、基準にする処理の CPU 時間を、同じ機械で交互に測る。
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { changedKit, editHooks } from "./edit-hook.ts";
import { spawnTimed } from "../test-support/cpu-time.ts";

const kit = changedKit();
const command = editHooks()[0].command.replace("edit-feedback.ts", "$& --only-here 10000");
const file = join(kit, "src/edit-feedback.ts");
const now = readFileSync(file, "utf8");
const twice = now.replace("  const { entries } = await check([]);\n", "  await check([]);\n  const { entries } = await check([]);\n");
if (twice === now) throw new Error("壊せない");
const cost = (c: string[]) => {
  const { status, cpuMs, stderr } = spawnTimed(c, { cwd: kit, input: "{}", env: { ...process.env, CLAUDE_PROJECT_DIR: kit } });
  if (status !== 0) throw new Error(stderr);
  return cpuMs;
};
const hook = () => cost(["sh", "-c", command]);
const broken = () => { writeFileSync(file, twice); try { return cost(["sh", "-c", command]); } finally { writeFileSync(file, now); } };
const jobs = {
  hook, broken,
  base: () => cost(["sh", "-c", "for i in 1 2 3 4 5; do cue export ./ledger -e nodes >/dev/null && node -e 0 && node -e 0 || exit 1; done"]),
};
const rows = Object.fromEntries(Object.keys(jobs).map(name => [name, [] as number[]]));
for (let i = 0; i < 3; i++) for (const [name, run] of Object.entries(jobs)) rows[name].push(run());
const least = (name: string, runs: number) => Math.min(...rows[name].slice(0, runs));
const ratio = (name: string, runs: number) => +(least(name, runs) / least("base", runs)).toFixed(2);
console.log(JSON.stringify({ rows, two: [ratio("hook", 2), ratio("broken", 2)], three: [ratio("hook", 3), ratio("broken", 3)] }));
