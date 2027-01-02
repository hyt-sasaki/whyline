import { existsSync, readFileSync } from "node:fs";
import { CannotEvaluate } from "./cannot-evaluate.ts";
import { readYaml } from "./cue.ts";

/** APM が、入れたパッケージとバージョンを記録するファイル。 */
export const APM_LOCK = "apm.lock.yaml";

/** repo（所有者/名前）から APM で入れたパッケージのバージョン。記録がなければ undefined。 */
export async function lockedVersion(repo: string): Promise<string | undefined> {
  if (!existsSync(APM_LOCK)) return;
  try {
    const lock = await readYaml(APM_LOCK) as { dependencies?: { repo_url?: string; version?: string }[] } | null;
    return lock?.dependencies?.find(({ repo_url }) => repo_url === repo)?.version;
  } catch (error) {
    if (error instanceof CannotEvaluate) throw error;
    throw new CannotEvaluate(`${APM_LOCK} を読めません。\n${error instanceof Error ? error.message : String(error)}`,
      `${APM_LOCK} を Git で元に戻すか、消してから、mise exec -- apm install を実行してください。`, { cause: error });
  }
}

/** APM が、約束の文などを書き込むファイル。 */
export const AGENTS = "AGENTS.md";

/** AGENTS.md の、APM が書き込む範囲の始まりと終わりに付ける目印。 */
export const MARKS = { start: "<!-- apm:start -->", end: "<!-- apm:end -->" };

/** AGENTS.md の、APM が書き込む範囲（2 つの目印の間）の文。目印がなければ undefined。 */
export function managedSection(): string | undefined {
  if (!existsSync(AGENTS)) return;
  return new RegExp(`${MARKS.start}(.*)${MARKS.end}`, "s").exec(readFileSync(AGENTS, "utf8"))?.[1];
}
