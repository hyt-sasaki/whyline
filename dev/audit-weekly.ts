import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { weeklyEnv, type TestTime } from "./weekly-reporter.ts";

// One JSON line per completed main check, including the two durations for #41.
export type WeeklyRun = {
  version: 1;
  ref: "origin/main";
  commit: string;
  startedAt: string;
  checkMs: number;
  whylineCheckMs: number;
  tests: TestTime[];
};

const increase = { factor: 2, ms: 1000 };

function milliseconds(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function durations(run: WeeklyRun): Map<string, number> {
  if (run.version !== 1 || run.ref !== "origin/main" || !/^[0-9a-f]{40}$/.test(run.commit) ||
    typeof run.startedAt !== "string" || !Number.isFinite(Date.parse(run.startedAt)) ||
    !milliseconds(run.checkMs) || !milliseconds(run.whylineCheckMs) ||
    !Array.isArray(run.tests) || !run.tests.length) throw new Error("週次点検の記録が不正です");
  const result = new Map<string, number>();
  for (const { id, durationMs } of run.tests) {
    const key = JSON.stringify(id);
    if (!Array.isArray(id) || id.length !== 3 || typeof id[0] !== "string" || !id[0] ||
      !Array.isArray(id[1]) || !id[1].length || !id[1].every((name) => typeof name === "string") ||
      !Number.isInteger(id[2]) || id[2] < 1 || !milliseconds(durationMs) || result.has(key)) {
      throw new Error(`テストの記録が不正か重複しています: ${key}`);
    }
    result.set(key, durationMs);
  }
  return result;
}

function label([file, names, occurrence]: TestTime["id"]): string {
  const text = [file, ...names].join(" › ") + (occurrence > 1 ? ` (${occurrence})` : "");
  return "<code>" + text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll("|", "&#124;").replace(/[\r\n]+/g, " ") + "</code>";
}

function weeklyReport(current: WeeklyRun, previous?: WeeklyRun): string {
  const sorted = current.tests;
  const lines = [
    "## テストの所要時間",
    "",
    `main \`${current.commit}\`（${current.startedAt}）`,
    `\`mise run check\` 全体 ${current.checkMs.toFixed(0)} ms（テスト ${sorted.length} 件）、うち \`whyline check\` ${current.whylineCheckMs.toFixed(0)} ms`,
    "",
    "### 所要時間が長いテスト（上位 10 件）",
    "",
    "| テスト | 今回 (ms) |",
    "| --- | ---: |",
    ...sorted.slice(0, 10).map(({ id, durationMs }) => `| ${label(id)} | ${durationMs.toFixed(1)} |`),
    "",
    "### 前回から大きく増えたテスト",
    "",
  ];
  if (previous === undefined) {
    lines.push("初回のため比較しません。");
  } else {
    const before = durations(previous);
    const rows: string[] = [];
    let compared = 0;
    for (const { id, durationMs } of sorted) {
      const last = before.get(JSON.stringify(id));
      if (last === undefined) continue;
      compared++;
      const delta = durationMs - last;
      if (durationMs >= last * increase.factor && delta >= increase.ms) {
        rows.push(`| ${label(id)} | ${last.toFixed(1)} | ${durationMs.toFixed(1)} | +${delta.toFixed(1)} |`);
      }
    }
    lines.push(`前回の main \`${previous.commit}\`（${previous.startedAt}）`);
    if (!compared) lines.push("前回と共通のテストがないため比較しません。");
    else lines.push(`共通の ${compared} 件のうち、前回の ${increase.factor} 倍以上で、${increase.ms} ms 以上増えたテストは ${rows.length} 件です。`);
    if (rows.length) lines.push("", "| テスト | 前回 (ms) | 今回 (ms) | 増加 (ms) |", "| --- | ---: | ---: | ---: |", ...rows);
  }
  return lines.join("\n");
}

export function recordWeekly(history: string, run: WeeklyRun, success: boolean): string {
  durations(run);
  const tests = run.tests.toSorted((a, b) => b.durationMs - a.durationMs ||
    (JSON.stringify(a.id) < JSON.stringify(b.id) ? -1 : 1));
  const current = { ...run, tests };
  const records = existsSync(history) ? readFileSync(history, "utf8") : "";
  const last = records.trim().split("\n").at(-1);
  const report = weeklyReport(current, last ? JSON.parse(last) : undefined);
  if (!success) return report + "\n\n検査に失敗したため、今回の記録は保存しません。";
  const separator = records && !records.endsWith("\n") ? "\n" : "";
  appendFileSync(history, separator + JSON.stringify(current) + "\n");
  return report;
}

function audit(): void {
  const gitDir = execFileSync("git", ["rev-parse", "--git-common-dir"], { encoding: "utf8" }).trim();
  const history = join(gitDir, "whyline-weekly.jsonl");
  const dir = mkdtempSync(join(tmpdir(), "whyline-weekly-"));
  try {
    // Stamp the actual worktree revision just after setup, before check starts.
    const setup = 'mise run setup && git rev-parse HEAD > "$WHYLINE_WEEKLY_DIR/commit"';
    const result = spawnSync("mise", ["run", "--at", "origin/main", "--at-setup", setup, "--continue-on-error", "check"], {
      env: weeklyEnv(dir), stdio: "inherit",
    });
    const end = Date.now();
    if (result.error) throw result.error;
    if (result.status === null) throw new Error(`週次点検が中断されました: ${result.signal}`);
    process.exitCode = result.status;
    const stamp = join(dir, "commit");
    if (!existsSync(stamp)) throw new Error("origin/main の準備が完了していません");
    if (!existsSync(join(dir, "whyline-ms"))) throw new Error("whyline check の所要時間がありません");
    if (!existsSync(join(dir, "tests.jsonl"))) throw new Error("テストごとの所要時間がありません");
    const commit = readFileSync(stamp, "utf8").trim();
    const start = statSync(stamp).mtime;
    const startedAt = start.toISOString();
    const checkMs = end - start.getTime();
    const whylineCheckMs = JSON.parse(readFileSync(join(dir, "whyline-ms"), "utf8"));
    const tests = readFileSync(join(dir, "tests.jsonl"), "utf8").trim().split("\n").flatMap((line) => JSON.parse(line));
    console.log(recordWeekly(history, {
      version: 1, ref: "origin/main", commit, startedAt, checkMs, whylineCheckMs, tests,
    }, result.status === 0));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    audit();
  } catch (error) {
    console.error("テストの所要時間を記録できません:", error instanceof Error ? error.message : error);
    process.exitCode ||= 1;
  }
}
