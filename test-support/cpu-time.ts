import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncOptions } from "node:child_process";

/**
 * コマンドを動かし、結果と、そこから呼んだコマンドも合わせた CPU 時間を返す。
 * 経過時間はほかのテストの負荷で伸びる（1.2 倍のはずの所が 3.7 倍になったことがある）ので、合否には CPU 時間を使う。
 */
export function spawnTimed(command: string[], options: SpawnSyncOptions = {}) {
  // sh の times は、最後の行に、終わりを待ったコマンドの CPU 時間を出す。
  const { error, status, stdout, stderr } = spawnSync("sh", ["-c", '"$@"; status=$?; times >&2; exit $status', "sh", ...command], { ...options, encoding: "utf8" });
  assert.ifError(error);
  const spent = /(?:^|\n)\S+ \S+\n(\d+)m([\d.]+)s (\d+)m([\d.]+)s\n$/.exec(stderr);
  assert.ok(spent, stderr);
  const [userMin, userSec, systemMin, systemSec] = spent.slice(1).map(Number);
  return { status, stdout, stderr: stderr.slice(0, spent.index), cpuMs: Math.round(((userMin + systemMin) * 60 + userSec + systemSec) * 1000) };
}
