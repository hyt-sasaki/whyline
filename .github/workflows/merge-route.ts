import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { offlineCue } from "../../dev/external/cue.ts";
import { gitOutput, localGit } from "../../dev/external/git.ts";
import { validTarget, type Candidate, type Target } from "../../dev/github/merge-target.ts";

// 書き込み権限のない job で実行する。PR のファイルを作業場所に展開せず、
// 一時リポジトリの HEAD だけを動かし、main にある CLI でコミットを読む。
export function route(target: Target, root = process.cwd()): string | Candidate {
  if (!validTarget(target)) throw new Error("対象の PR とコミットが不明です。");
  const cwd = mkdtempSync(join(tmpdir(), "whyline-route-"));
  const options = {
    cwd, timeout: 90_000, stdio: "pipe", maxBuffer: 16 * 1024 * 1024,
    env: { PATH: process.env.PATH, HOME: cwd, ...localGit, ...offlineCue },
  } as const;
  const git = (...args: string[]) => gitOutput(args, options);
  try {
    const main = git("-C", root, "rev-parse", "HEAD").trim();
    git("clone", "--shared", "--no-checkout", "--template=", "--", root, ".");
    git("update-ref", "--no-deref", "HEAD", target.head);
    // 判定の道具、フックと配布スキルは小さな変更や移動でも管理者が読む（#323）。
    const paths = git("diff", "--no-renames", "--name-only", "-z", "--ignore-submodules=none",
      main + "...HEAD", "--", "src", "apm");
    if (paths) return "src/ または apm/ に変更があります。";
    const result = JSON.parse(execFileSync(process.execPath, [join(root, "src/main.ts"), "route", "--base", main],
      { ...options, encoding: "utf8" }));
    if (result.route !== "auto-merge") return "main の判定が「読まずにマージ」ではありません。";
    return { number: target.number, head: target.head, main };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    const target: Target = JSON.parse(process.env.TARGET!);
    const result = route(target);
    if (typeof result === "string") console.log(result);
    else appendFileSync(process.env.GITHUB_OUTPUT!, `candidate=${JSON.stringify(result)}\n`);
  } catch {
    // パスや診断に含まれる文字列を workflow コマンドとして扱わせない。
    console.error("main で区分を判定できないため、マージしません。");
    process.exitCode = 1;
  }
}
