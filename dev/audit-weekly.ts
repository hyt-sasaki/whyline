import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { sourceLines } from "../acceptance/REQ-tbfe.size-limits.test.ts";
import { exportCue } from "./external/cue.ts";
import { extractArchive, gitOutput, headCommand, offlineGit } from "./external/git.ts";
import { weeklyEnv, type TestTime } from "./weekly-reporter.ts";
import { weeklyViewpoints } from "./weekly-viewpoints.ts";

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
const marker = "whyline-weekly-durations";
const commentLimit = 65_536;

function milliseconds(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function compact({ version, ref, commit, startedAt, checkMs, whylineCheckMs, tests }: WeeklyRun) {
  if (!milliseconds(checkMs) || !milliseconds(whylineCheckMs) || !Array.isArray(tests)) {
    throw new Error("週次点検の記録が不正です");
  }
  return { version, ref, commit, startedAt, tests: tests.map(({ id, durationMs }) => [id, durationMs] as const) };
}

function baseline({ version, ref, commit, startedAt, tests }: ReturnType<typeof compact>) {
  if (version !== 1 || ref !== "origin/main" || typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit) ||
    typeof startedAt !== "string" || !Number.isFinite(Date.parse(startedAt)) ||
    new Date(startedAt).toISOString().replace(".000Z", "Z") !== startedAt.replace(".000Z", "Z") ||
    !Array.isArray(tests) || !tests.length) throw new Error("週次点検の記録が不正です");
  const times = new Map<string, number>();
  for (const pair of tests) {
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error("テストの記録が不正です");
    const [id, durationMs] = pair;
    const key = JSON.stringify(id);
    if (!Array.isArray(id) || id.length !== 3 || typeof id[0] !== "string" || !id[0] ||
      !Array.isArray(id[1]) || !id[1].length || !id[1].every((name) => typeof name === "string" && name.length) ||
      !Number.isSafeInteger(id[2]) || id[2] < 1 || !milliseconds(durationMs) || times.has(key)) {
      throw new Error(`テストの記録が不正か重複しています: ${key}`);
    }
    times.set(key, durationMs);
  }
  return { commit, startedAt, times };
}

function hiddenRecord({ version, ref, commit, startedAt, tests }: ReturnType<typeof compact>): string {
  // Keep even test names containing "-->" or line separators inside one HTML comment.
  const json = JSON.stringify({ version, ref, commit, startedAt, tests })
    .replace(/[<>\u2028\u2029]|-(?=-)/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  return `<!-- ${marker}: ${json} -->`;
}

export function readPrevious(file: string) {
  let body: string;
  try {
    body = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file));
  } catch {
    throw new Error(`--previous のファイルを読み取れません: ${file}`);
  }
  const count = body.match(new RegExp(`<!--\\s*${marker}\\b`, "g"))?.length ?? 0;
  if (!count) throw new Error("前回の報告書に週次点検の記録がありません");
  if (count !== 1) throw new Error("前回の報告書に週次点検の記録が複数あります");
  try {
    const match = body.match(new RegExp(`^<!-- ${marker}: (.+) -->$`, "m"));
    if (!match) throw new Error();
    const data = JSON.parse(match[1]);
    // Accept exactly the emitted format, not extra fields, duplicate keys or trailing markup.
    if (match[0] !== hiddenRecord(data)) throw new Error();
    return baseline(data);
  } catch {
    throw new Error("前回の報告書の週次点検の記録が不正です");
  }
}

function code(text: string): string {
  return "<code>" + text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll("|", "&#124;").replace(/[\r\n\u2028\u2029]+/g, " ") + "</code>";
}

function label([file, names, occurrence]: TestTime["id"]): string {
  return code([file, ...names].join(" › ") + (occurrence > 1 ? ` (${occurrence})` : ""));
}

export function weeklyModelRules(commit: string, cwd = process.cwd()): string {
  const heading = "## 未検証のモデルがある規則";
  const config = "config/instruction-rules.cue";
  try {
    // 点検中に origin/main が動いても、所要時間と同じ commit の一覧を読む。
    const options = { cwd, stdio: "pipe", timeout: 15_000 } as const;
    const input = gitOutput(["show", `${commit}:${config}`], options);
    const json = exportCue(["cue:", "-", "-e", "_untested"], { ...options, input });
    const missing: Record<string, string[]> = JSON.parse(json);
    const rows = Object.entries(missing).map(([id, models]) => `- ${code(id)}　${models.map(code).join("、")}`);
    if (!rows.length) return "";
    return [
      `${heading}（${rows.length} 件）`, "", ...rows, "",
      "1. 規則を 1 つずつ取り上げ、規則あり・なしのリポジトリを 3 つずつ用意してください。",
      "2. 規則を足すきっかけになった失敗を誘う課題を選んでください。なければ `whyline-trials` に作ってください。" +
        "その規則の横にあるモデルごとに、規則あり・なしで同じ課題を同じ回数だけ解かせてください。",
      `3. 規則なしでその失敗が起きたら、\`${config}\` でその規則の \`tested_on\` にモデル名を追加してください。` +
        "起きなければ、規則を消す PR を出してください。",
    ].join("\n");
  } catch {
    return `${heading}\n\n未集計です。点検した commit の \`${config}\` と cue の実行結果を確認してください。`;
  }
}

// The history lives in the common git directory, including when the audit runs from a worktree.
function countCommit(cwd: string, commit: string) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-src-"));
  try {
    extractArchive(commit, ["src"], dir, { cwd, env: { ...process.env, ...offlineGit }, stdio: "pipe", timeout: 15_000 });
    return sourceLines(dir);
  } catch {
    return undefined;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function sourceReport(cwd: string, commit: string, previous?: string): string {
  const heading = "## 製品のコードの行数（REQ-tbfe）";
  const current = countCommit(cwd, commit);
  if (!current) return `${heading}\n\n未集計です。今回の commit の \`src/\` を確認してください。`;
  const before = previous ? countCommit(cwd, previous) : undefined;
  const signed = (n: number) => n > 0 ? `+${n}` : String(n);
  const lines = [heading, "", "空行とコメントを除きました。L1 は入口の `src/main.ts` と `check`・`guard` のツールの合計です。", ""];
  if (!before) lines.push(previous ? "前回の commit の `src/` を集計できないため、差は不明です。" : "初回のため差は出しません。", "");
  lines.push("| 場所 | 今回（行） | 前回との差（行） | 対応 |", "| --- | ---: | ---: | --- |");
  const places = new Set([...current.places.keys(), ...(before?.places.keys() ?? [])]);
  for (const place of [...places].sort()) {
    const now = current.places.get(place) ?? 0;
    const last = before?.places.get(place) ?? 0;
    const delta = now - last;
    // Compare integers so exactly 20% never warns. Zero has no growth rate.
    const action = !before || delta <= 0 ? "" : last === 0 ? "前回 0 行のため増加率なし"
      : delta * 5 > last ? "2 割超。理由か、分ける案を書く" : "";
    lines.push(`| ${code(place)} | ${now} | ${before ? signed(delta) : "—"} | ${action} |`);
  }
  if (before) {
    const paths = new Set([...current.files.keys(), ...before.files.keys()]);
    const changes = [...paths].sort().map(path => ({
      path, delta: (current.files.get(path) ?? 0) - (before.files.get(path) ?? 0),
    })).filter(({ delta }) => delta !== 0).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    lines.push("", "### 行数の増減が大きいファイル（上位 3 件）", "");
    if (!changes.length) lines.push("行数が変わったファイルはありません。");
    for (const { path, delta } of changes.slice(0, 3)) lines.push(`- ${code(path)}　${signed(delta)} 行`);
  }
  return lines.join("\n");
}

function weeklyReport(current: WeeklyRun, previous?: ReturnType<typeof baseline>): string {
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
    const rows: string[] = [];
    let compared = 0;
    for (const { id, durationMs } of sorted) {
      const last = previous.times.get(JSON.stringify(id));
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

export function recordWeekly(history: string, run: WeeklyRun, success: boolean, previous?: ReturnType<typeof baseline>,
  ...sections: string[]): string {
  const tests = run.tests.toSorted((a, b) => b.durationMs - a.durationMs ||
    (JSON.stringify(a.id) < JSON.stringify(b.id) ? -1 : 1));
  const current = { ...run, tests };
  const record = compact(current);
  baseline(record);
  const records = existsSync(history) ? readFileSync(history, "utf8") : "";
  const last = records.trim().split("\n").at(-1);
  const before = previous ?? (last ? baseline(compact(JSON.parse(last))) : undefined);
  const report = [
    weeklyReport(current, before), sourceReport(dirname(history), current.commit, before?.commit), ...sections,
    success ? hiddenRecord(record) : "検査に失敗したため、今回の記録は保存しません。",
  ].filter(Boolean).join("\n\n");
  // Include the final newline printed by console.log. Never publish or save a partial run.
  if (report.length + 1 > commentLimit) {
    throw new Error("週次点検の報告書が GitHub の上限 65,536 字を超えるため、表示も保存もしません");
  }
  if (!success) return report;
  const separator = records && !records.endsWith("\n") ? "\n" : "";
  appendFileSync(history, separator + JSON.stringify(current) + "\n");
  return report;
}

function audit(args: string[]): void {
  if (args.length && (args.length !== 2 || args[0] !== "--previous" || !args[1] || args[1].startsWith("-"))) {
    throw new Error("使い方: mise run audit:weekly -- --previous <前回の報告書>");
  }
  const previous = args.length ? readPrevious(args[1]) : undefined;
  const gitDir = gitOutput(["rev-parse", "--git-common-dir"]).trim();
  const history = join(gitDir, "whyline-weekly.jsonl");
  const dir = mkdtempSync(join(tmpdir(), "whyline-weekly-"));
  try {
    // Stamp the actual worktree revision just after setup, before check starts.
    const setup = `mise run setup && ${headCommand} > "$WHYLINE_WEEKLY_DIR/commit"`;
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
    }, result.status === 0, previous, weeklyViewpoints(commit), weeklyModelRules(commit)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    audit(process.argv.slice(2));
  } catch (error) {
    console.error("テストの所要時間を記録できません:", error instanceof Error ? error.message : error);
    process.exitCode ||= 1;
  }
}
