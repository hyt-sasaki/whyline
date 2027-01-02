// 呼び出すファイル。部品を用意して、同じフォルダーの commands.ts を動かす。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

const scripts = import.meta.dirname;
const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as { version?: string; dependencies?: Record<string, string> };

/** Node.js と同じ順に親のフォルダーを探し、最初に見つかった部品のバージョンを返す。 */
function installed(name: string, dir: string): string | undefined {
  const file = join(dir, "node_modules", name, "package.json");
  if (existsSync(file)) return read(file).version;
  return dirname(dir) === dir ? undefined : installed(name, dirname(dir));
}

/** 部品を使えるフォルダー。同じバージョンが手元にあればここを、なければリポジトリの外に用意したものを使う。 */
function prepare(): string {
  const parts = Object.entries(read(join(scripts, "package.json")).dependencies ?? {});
  if (parts.every(([name, version]) => installed(name, scripts) === version)) return scripts;

  const files = readdirSync(scripts).filter(name => /\.(ts|json)$/.test(name)).sort();
  const hash = createHash("sha256");
  for (const name of files) hash.update(`${name}\0`).update(readFileSync(join(scripts, name))).update("\0");
  const cache = process.env.XDG_CACHE_HOME ?? "";
  // 相対パスは、呼んだリポジトリの中を指してしまうので使わない。
  const root = join(isAbsolute(cache) ? cache : join(homedir(), ".cache"), "whyline-explainer");
  const ready = join(root, hash.digest("hex"));
  // キャッシュを掃除するツールは、フォルダーを残して中だけを消すことがある。
  const complete = () => files.every(name => existsSync(join(ready, name))) &&
    parts.every(([name]) => existsSync(join(ready, "node_modules", name, "package.json")));
  if (complete()) return ready;

  mkdirSync(root, { recursive: true });
  const staging = mkdtempSync(join(root, "tmp-"));
  try {
    for (const name of files) cpSync(join(scripts, name), join(staging, name));
    // 標準出力には結果だけを出すので、npm の出力は標準エラーに回す。
    const npm = spawnSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--no-update-notifier"], { cwd: staging, stdio: ["ignore", 2, 2] });
    if (npm.status !== 0) {
      throw new Error("コマンドが使う部品を npm から取れませんでした。通信できる環境で、もう一度動かしてください" +
        (npm.error ? `（${npm.error.message}）` : ""));
    }
    // 途中で止まったフォルダーを使わないよう、終わってから名前を付ける。同時に動いた別の処理が先に置いていれば、それを使う。
    try {
      if (!complete()) rmSync(ready, { recursive: true, force: true });
      renameSync(staging, ready);
    } catch (error) {
      if (!complete()) throw error;
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return ready;
}

try {
  const { run } = await import(pathToFileURL(join(prepare(), "commands.ts")).href) as typeof import("./commands.ts");
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  console.log(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 2;
}
