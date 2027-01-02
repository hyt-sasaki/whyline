import { availableParallelism } from "node:os";
import { runAtMain } from "../../modules/external/mise.ts";

function measure() {
  const { status, stdout } = runAtMain("mise run setup >&2", ["edit-hook:time"], { stdio: ["ignore", "pipe", 2] });
  if (status !== 0) throw new Error(`mise run edit-hook:time が終了コード ${status} で終わりました`);
  return stdout;
}

/**
 * 編集のあとのフックが答えるまでの経過時間を報告する。上限を超えても、点検は落とさない（DEC-c7qe）。
 * ほかの検査と同時に動くと何倍にも伸びるので、全検査が終わってから呼ぶ。
 */
export function weeklyEditHook(read = measure) {
  const heading = "## 編集のあとのフックの時間\n\n";
  try {
    const found = /\{.*\}/.exec(read());
    if (!found) throw new Error("測った値がありません");
    const { value, limit, whenExceeded } = JSON.parse(found[0]) as { value: number; limit: number; whenExceeded: string };
    const line = `編集のあとのフックが答えるまでの時間は ${value} ms、上限は ${limit} ms です（CPU ${availableParallelism()} コア）。`;
    if (value <= limit) return { summary: [], details: heading + line };
    const over = line + whenExceeded;
    return { summary: [over], details: heading + over };
  } catch (error) {
    return {
      summary: ["未集計　編集のあとのフックの時間"],
      details: `${heading}測れなかったため未集計です。理由：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
