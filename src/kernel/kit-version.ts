import { existsSync, readFileSync } from "node:fs";
import { CannotEvaluate } from "../external/cannot-evaluate.ts";
import { readYaml } from "../external/cue.ts";
import type { Violation } from "./graph.ts";

const LOCK = "apm.lock.yaml";

/** 実行している whyline のバージョン。 */
export function kitVersion(): string {
  return JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
}

/** APM で入れた whyline のスキルとフックが、CLI と違うバージョンなら、その違反を返す。 */
export async function versionDrift(): Promise<Violation[]> {
  if (!existsSync(LOCK)) return [];
  const installed = await lockedVersion();
  if (!installed) return [];
  const cli = kitVersion();
  if (installed === cli) return [];
  return [{
    rule: "REQ-38cs", id: LOCK,
    message: `whyline の CLI は ${cli}、APM で入れたスキルとフックは ${installed} です。バージョンが違うと、CLI にないコマンドを案内したり、フックが編集を止め損ねたりします。`,
    fix: "mise.toml の github:hyt-sasaki/whyline のバージョンと、apm.yml の hyt-sasaki/whyline/apm# の後のタグを、同じバージョンにそろえてください。"
      + "そのあと mise install と mise exec -- apm install を実行してください。",
  }];
}

/** apm.lock.yaml に記録された whyline のバージョン。記録がなければ undefined。 */
async function lockedVersion(): Promise<string | undefined> {
  try {
    const lock = await readYaml(LOCK) as { dependencies?: { repo_url?: string; version?: string }[] } | null;
    return lock?.dependencies?.find(({ repo_url }) => repo_url === "hyt-sasaki/whyline")?.version;
  } catch (error) {
    if (error instanceof CannotEvaluate) throw error;
    throw new CannotEvaluate(`${LOCK} を読めません。\n${error instanceof Error ? error.message : String(error)}`,
      `${LOCK} を Git で元に戻すか、消してから、mise exec -- apm install を実行してください。`, { cause: error });
  }
}
