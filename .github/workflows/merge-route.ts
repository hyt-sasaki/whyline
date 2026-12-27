import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validTarget, type Target } from "../../dev/github/merge-target.ts";

// 書き込み権限のない job で実行する。PR のファイルを作業場所に展開せず、
// 一時リポジトリの HEAD だけを動かし、main にある CLI でコミットを読む。
export function route(target: Target, root = process.cwd()): string | undefined {
  if (!validTarget(target)) throw new Error("対象の PR とコミットが不明です。");
  const cwd = mkdtempSync(join(tmpdir(), "whyline-route-"));
  const run = (command: string, ...args: string[]) => execFileSync(command, args, {
    cwd, timeout: 90_000, encoding: "utf8", stdio: "pipe", maxBuffer: 16 * 1024 * 1024,
    env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_NO_LAZY_FETCH: "1",
      GIT_ALLOW_PROTOCOL: "file", CUE_REGISTRY: "none" },
  });
  try {
    if (run("git", "-C", root, "rev-parse", "HEAD").trim() !== target.base) return "main が変わりました。";
    run("git", "clone", "--shared", "--no-checkout", "--template=", "--", root, ".");
    run("git", "update-ref", "--no-deref", "HEAD", target.head);
    // 判定の道具、フックと配布スキルは小さな変更や移動でも管理者が読む（#323）。
    const paths = run("git", "diff", "--no-renames", "--name-only", "-z", "--ignore-submodules=none",
      target.base + "...HEAD", "--", "src", "apm");
    if (paths) return "src/ または apm/ に変更があります。";
    const result = JSON.parse(run(process.execPath, join(root, "src/main.ts"), "route", "--base", target.base));
    if (result.route !== "auto-merge") return "main の判定が「読まずにマージ」ではありません。";
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    const target: Target = JSON.parse(process.env.TARGET!);
    const reason = route(target);
    if (reason) console.log(reason);
    else appendFileSync(process.env.GITHUB_OUTPUT!, `candidate=${JSON.stringify(target)}\n`);
  } catch {
    // パスや診断に含まれる文字列を workflow コマンドとして扱わせない。
    console.error("main で区分を判定できないため、マージしません。");
    process.exitCode = 1;
  }
}
