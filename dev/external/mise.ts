import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { devNull } from "node:os";
import { dirname, join } from "node:path";

// setup から PR のコードが動く。呼び出し元の認証情報、設定ファイル、キャッシュは引き継がない。
export function copyEnvironment(home: string) {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, HOME: home, TMPDIR: home,
    NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS, SSL_CERT_FILE: process.env.SSL_CERT_FILE,
    NO_PROXY: process.env.NO_PROXY, no_proxy: process.env.no_proxy,
  };
  for (const key of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) {
    const value = process.env[key];
    if (!value) continue;
    const url = URL.parse(value);
    if (!url || url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== "/")) {
      throw new Error(`${key} を検査に渡せません。認証情報を含まないプロキシの URL を使ってください。`);
    }
    env[key] = value;
  }
  return env;
}

export function checkCopy(cwd: string, home: string) {
  const env = {
    ...copyEnvironment(home), MISE_TRUSTED_CONFIG_PATHS: cwd, MISE_CEILING_PATHS: dirname(cwd),
    MISE_SYSTEM_CONFIG_DIR: devNull,
  };
  const start = Date.now();
  const setup = spawnSync("mise", ["run", "setup"], { cwd, env, stdio: ["ignore", 2, 2] });
  if (setup.status !== 0) throw new Error("mise run setup に失敗しました。依存の取得とツールの版を確認してください。");
  const ready = Date.now();
  const report = join(home, "report.json");
  const check = spawnSync("mise", ["run", "--continue-on-error", "--report-file", report, "check"],
    { cwd, env, stdio: ["ignore", 2, 2] });
  try {
    const { version, tasks, status } = JSON.parse(readFileSync(report, "utf8")) as {
      version: number; tasks: { name: string; status: string }[]; status: string;
    };
    if (version !== 1 || check.status === null || !tasks.some(t => t.name === "check") ||
      tasks.some(t => !["passed", "failed"].includes(t.status) || !t.name || typeof t.name !== "string")) throw new Error();
    const failed = tasks.filter(t => t.status === "failed").map(t => t.name).sort();
    const passed = failed.length === 0;
    if (status !== (passed ? "passed" : "failed") || passed !== (check.status === 0)) throw new Error();
    return { failed, setupMs: ready - start, checkMs: Date.now() - ready };
  } catch {
    throw new Error("検査の結果を確認できません。mise run の --report-file 対応と中断の有無を確認してください。");
  }
}
