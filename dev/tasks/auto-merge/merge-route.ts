import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { offlineCue } from "../../modules/external/cue.ts";
import { gitOutput, localGit } from "../../modules/external/git.ts";
import { writeWorkflowOutput } from "../../modules/github/ci.ts";
import { validTarget, type Candidate, type Target } from "./merge-target.ts";
import { mergeableRoute } from "./review-route.ts";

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
    const result = JSON.parse(execFileSync(process.execPath, [join(root, "src/main.ts"), "route", "--base", main],
      { ...options, encoding: "utf8" })) as { route: string };
    if (result.route !== mergeableRoute) return "main の判定が、自動マージの候補ではありません。";
    return { number: target.number, head: target.head, main };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    const target = JSON.parse(process.env.TARGET!) as Target;
    const result = route(target);
    if (typeof result === "string") console.log(result);
    else writeWorkflowOutput(process.env, "candidate", result);
  } catch {
    // パスや診断に含まれる文字列を workflow コマンドとして扱わせない。
    console.error("main で区分を判定できないため、マージしません。");
    process.exitCode = 1;
  }
}
