import { existsSync } from "node:fs";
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
