import { readFileSync } from "node:fs";

/** 実行している whyline のバージョン。 */
export function kitVersion(): string {
  return JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
}
