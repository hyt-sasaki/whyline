import { readFileSync } from "node:fs";

/** 実行している whyline のバージョン。 */
export function kitVersion(): string {
  const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
  return version;
}

/** 実行している whyline が配る、AI エージェントが守る約束の文。 */
export function agentPromise(): string {
  return readFileSync(new URL("../../apm/.apm/instructions/whyline.instructions.md", import.meta.url), "utf8").trim();
}
