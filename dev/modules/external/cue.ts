import { execFileSync, spawnSync, type ExecFileSyncOptions } from "node:child_process";

export const offlineCue = { CUE_REGISTRY: "none" };

const output = { encoding: "utf8", timeout: 15_000 } as const;

export function exportCue(args: string[], options: Pick<ExecFileSyncOptions, "cwd" | "input" | "stdio" | "timeout" | "maxBuffer"> = {}) {
  return execFileSync("cue", ["export", ...args], { ...output, ...options });
}

/** CUE の値を読む。どの形かは、呼ぶ側が確かめる。 */
export function readCue(...args: Parameters<typeof exportCue>): unknown {
  return JSON.parse(exportCue(...args));
}

// 指示ファイルの検査は、定義の誤り（終了 1）と検査できなかった場合を区別する。
export function tryExportCue(args: string[], cwd: string, input?: string) {
  return spawnSync("cue", ["export", ...args], { ...output, cwd, input });
}
