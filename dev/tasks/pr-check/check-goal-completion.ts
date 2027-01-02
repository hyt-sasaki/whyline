import { readFileSync } from "node:fs";
import { marked, type MarkedToken } from "marked";
import { baseCommit } from "../../modules/external/check-base.ts";
import { exportCue } from "../../modules/external/cue.ts";
import { gitOutput, noLazyFetch } from "../../modules/external/git.ts";
import { openGoalIssues } from "../../modules/github/goal-issues.ts";

const file = "ledger/goals.cue";

function done(input: string): string[] {
  const expression = '[for id, g in nodes if g.kind == "Goal" && g.status == "done" { id }]';
  return JSON.parse(exportCue(["cue:", "-", "-e", expression], { input, stdio: "pipe" })) as string[];
}

function completed(base: string): string[] {
  const before = gitOutput(["show", base + ":" + file], { stdio: "pipe" });
  const current = readFileSync(file, "utf8");
  if (current === before) return [];
  const previous = new Set(done(before));
  return done(current).filter(goal => !previous.has(goal));
}

function unchecked(body: string | null): string[] {
  const items: string[] = [];
  void marked.walkTokens(marked.lexer(body ?? ""), leaf => {
    const token = leaf as MarkedToken;
    if (token.type !== "list_item" || token.checked) return;
    // 説明のない [ ] は通常のリスト項目として解析される。
    if (!token.task && token.text.split("\n", 1)[0].trim() !== "[ ]") return;
    items.push(token.raw.split("\n", 1)[0].trim());
  });
  return items;
}

function check() {
  Object.assign(process.env, noLazyFetch);
  const base = baseCommit(process.cwd());
  const goals = completed(base);
  if (!goals.length) return [];

  // CI の仮マージや基点側のメッセージを点検の指定に使わない。
  const messages = gitOutput(["log", "--no-merges", "--format=%B", base + "..HEAD"], { stdio: "pipe" });
  const closes = [...messages.matchAll(/\bCloses[ \t]+#([1-9]\d*)\b/gi)].map(m => Number(m[1]));
  const errors: string[] = [];
  if (closes.length > 1) {
    errors.push("コミットメッセージの Closes #番号 は点検の Issue 1 件だけにしてください。");
  }
  const review = closes.length === 1 ? closes[0] : undefined;
  for (const { goal, issues } of openGoalIssues(goals)) {
    const remaining = issues.filter(i => i.number !== review);
    if (remaining.length) {
      errors.push(`${goal} に開いた Issue が残っています。閉じる、または別のマイルストーンに移して理由を書いてください。`);
      for (const i of remaining) errors.push(`  #${i.number} ${i.title}`);
    }
    const issue = issues.find(i => i.number === review);
    if (!issue) continue;
    const tasks = unchecked(issue.body);
    if (tasks.length) {
      errors.push(`${goal} の点検 #${issue.number} で次の作業を終え、本文にチェックを付けてください。`);
      for (const task of tasks) errors.push("  " + task);
    }
  }
  return errors;
}

try {
  const errors = check();
  // Issue の題や本文をログの新しい行やワークフローの命令にしない。
  for (const message of errors) console.error(message.replace(/[\r\n]/g, " ").replaceAll("##[", "## ["));
  if (errors.length) process.exitCode = 1;
} catch (error) {
  console.error("GOAL の完了を評価できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
