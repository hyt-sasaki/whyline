import { filesAt, gitOutput } from "../../modules/external/git.ts";
import { agentsLines, sizeLimits, sourceLinesAt } from "../../modules/external/source-lines.ts";
import type { DailyCommits } from "./history.ts";

// null は読めなかった日。limit がない日は、上限がまだ決まっていない。
export type LimitPoint = { date: string; value: number | null; limit?: number | null };
export type LimitTrend = { name: string; points: LimitPoint[] };

function readable<T>(read: () => T): T | null {
  try { return read(); } catch { return null; }
}

// 値はどの日もいまの数え方で数え直し、上限はその日のコミットから読む。値も上限も、1 つずつ別々に欠測にする。
export function limitTrends(days: DailyCommits["days"], cwd = process.cwd()): LimitTrend[] {
  const options = { cwd, timeout: 15_000, stdio: "pipe" } as const;
  const agents: LimitPoint[] = [];
  const l1: LimitPoint[] = [];
  for (const { date, id } of days) {
    const read = (path: string) => gitOutput(["show", `${id}:${path}`], options);
    const limits = readable(() => sizeLimits(filesAt(options, id, "acceptance"), read));
    agents.push({ date, value: readable(() => agentsLines(read("AGENTS.md"))), limit: limits ? limits.agents : null });
    l1.push({ date, value: readable(() => sourceLinesAt(cwd, id).places.get("L1") ?? 0), limit: limits ? limits.l1 : null });
  }
  return [{ name: "AGENTS.md", points: agents },
    { name: "検査の判定ロジック（L1）", points: l1 }];
}
