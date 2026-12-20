// #114 の未確定な出力契約を確かめる手元用の再現手順。受け入れ関門には入れない。
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const commit = git("rev-parse", "HEAD").trim();
const before = git("status", "--porcelain");
if (before !== "") throw new Error("作業ツリーを空にしてから実行してください。");

const runs = Array.from({ length: 3 }, () => {
  const result = spawnSync(process.execPath, ["src/main.ts", "check", "--base", commit], {
    cwd: root, encoding: "utf8", timeout: 30_000,
  });
  if (result.error) throw result.error;
  return { exit: result.status, stdout: result.stdout, stderr: result.stderr };
});

console.log(JSON.stringify({ commit, runs }, null, 2));
const changed = git("status", "--porcelain") !== before;
const mismatched = runs.some((run) => JSON.stringify(run) !== JSON.stringify(runs[0]));
if (changed || mismatched || runs.some(({ exit }) => exit !== 0)) process.exitCode = 1;
