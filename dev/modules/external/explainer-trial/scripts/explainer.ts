// 部品を npm からリポジトリの外へ取り、同じフォルダーの処理をそこで動かす。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const scripts = import.meta.dirname;
const hash = createHash("sha256");
const files = readdirSync(scripts).filter(name => name !== "node_modules").sort();
for (const name of files) hash.update(`${name}\0`).update(readFileSync(join(scripts, name))).update("\0");
const root = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "whyline-explainer");
const ready = join(root, hash.digest("hex"));

if (!existsSync(ready)) {
  mkdirSync(root, { recursive: true });
  const staging = mkdtempSync(join(root, "tmp-"));
  try {
    for (const name of files) cpSync(join(scripts, name), join(staging, name));
    const npm = spawnSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: staging, stdio: ["ignore", 2, 2] });
    if (npm.status === 0) {
      // 途中で止まったフォルダーを使わないよう、終わってから名前を付ける。同時に動いた別の処理が先に置いていれば、それを使う。
      try { renameSync(staging, ready); } catch (error) { if (!existsSync(ready)) throw error; }
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
if (existsSync(ready)) {
  process.exitCode = spawnSync(process.execPath, [join(ready, "trial.ts"), ...process.argv.slice(2)], { stdio: "inherit" }).status ?? 2;
} else {
  console.error("部品を npm から取れませんでした。通信できる環境で、もう一度動かしてください。");
  process.exitCode = 2;
}
