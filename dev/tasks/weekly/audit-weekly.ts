import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readCue } from "../../modules/external/cue.ts";
import { gitOutput, headCommand } from "../../modules/external/git.ts";
import { sha } from "../../modules/github/responses.ts";
import { jsonLine } from "./json-line.ts";
import type { TestTime } from "./weekly-reporter.ts";

export const weeklyHistory = "whyline-weekly.jsonl";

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

/** files は、報告と一緒に置き、点検する人が Issue の Artifacts に載せるファイル。 */
type Section = { summary: string[]; details: string; files?: Record<string, string> };
type Header = Pick<WeeklyRun, "ref" | "commit" | "startedAt">;
type Durations = Pick<WeeklyRun, "checkMs" | "whylineCheckMs">;
type Previous = Pick<Header, "commit" | "startedAt"> & Partial<Durations> & { times: Map<string, number> };

function milliseconds(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function baseline({ ref, commit, startedAt }: Header, tests: TestTime[]): Previous {
  if (ref !== "origin/main" || typeof commit !== "string" || !sha.test(commit) ||
    typeof startedAt !== "string" || !Number.isFinite(Date.parse(startedAt)) ||
    new Date(startedAt).toISOString().replace(".000Z", "Z") !== startedAt.replace(".000Z", "Z") ||
    !Array.isArray(tests) || !tests.length) throw new Error("週次点検の記録が不正です");
  const times = new Map<string, number>();
  for (const { id, durationMs } of tests) {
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

// 手元の履歴と、別のクローンへ渡す JSONL は、どちらも 2 つの時間を必須にする。
function measured(header: Header & Durations, tests: TestTime[]) {
  const { checkMs, whylineCheckMs } = header;
  if (!milliseconds(checkMs) || !milliseconds(whylineCheckMs)) throw new Error("週次点検の記録が不正です");
  return { ...baseline(header, tests), checkMs, whylineCheckMs };
}

function fromRun(run: WeeklyRun) {
  if (run.version !== 1) throw new Error("週次点検の記録が不正です");
  return measured(run, run.tests);
}

function durations({ ref, commit, startedAt, checkMs, whylineCheckMs, tests }: WeeklyRun): string {
  return [jsonLine({ version: 2, ref, commit, startedAt, checkMs, whylineCheckMs }), ...tests.map(({ id, durationMs }) =>
    jsonLine({ id, durationMs }))].join("\n") + "\n";
}

function readDurations(body: string): Previous {
  const [first, ...lines] = body.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const header = JSON.parse(first) as Header & Durations & { version: unknown };
  if (header.version !== 2 || Object.keys(header).length !== 6) throw new Error();
  const tests = lines.map(line => {
    const test = JSON.parse(line) as TestTime;
    if (Object.keys(test).length !== 2) throw new Error();
    return test;
  });
  return measured(header, tests);
}

// #376 の報告から初回だけ引き継ぐ。#518 でこの読み取りを外す。
function readLegacy(body: string): Previous {
  const match = /^<!-- whyline-weekly-durations: (.+) -->$/m.exec(body);
  if (!match) throw new Error();
  const { version, ref, commit, startedAt, tests } = JSON.parse(match[1]) as
    Header & { version: unknown; tests: [TestTime["id"], number][] };
  // 以前の書式と照合し、余分なキー、重複したキー、コメントの途中終了を拒む。
  if (version !== 1 || match[1] !== jsonLine({ version, ref, commit, startedAt, tests }).replace(/-(?=-)/g, "\\u002d")) {
    throw new Error();
  }
  const previous = baseline({ ref, commit, startedAt }, tests.map(pair => {
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error();
    return { id: pair[0], durationMs: pair[1] };
  }));
  const [row, extra] = body.matchAll(/^main `([0-9a-f]{40})`（([^）\r\n]+)）\r?\n`mise run check` 全体 (\d+) ms（テスト (\d+) 件）、うち `whyline check` (\d+) ms$/gm);
  if (row && !extra && row[1] === commit && row[2] === startedAt && Number(row[4]) === previous.times.size &&
      milliseconds(Number(row[3])) && milliseconds(Number(row[5]))) {
    previous.checkMs = Number(row[3]);
    previous.whylineCheckMs = Number(row[5]);
  }
  return previous;
}

export function readPrevious(file: string): Previous {
  const invalid = "前回の週次点検の記録が不正です";
  const unreadable = `--previous のファイルを読み取れません: ${file}`;
  let bytes: Buffer;
  try {
    bytes = readFileSync(file);
  } catch {
    throw new Error(unreadable);
  }
  let body: string;
  try {
    body = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // 日本語の名前などが文字の途中で切れた場合も、壊れた記録として扱う。
    throw new Error(`${invalid}。${unreadable}`);
  }
  const jsonl = /^\s*\{/.test(body);
  const count = body.match(/<!--\s*whyline-weekly-durations\b/g)?.length ?? 0;
  if (!jsonl && !count && !file.endsWith(".jsonl")) throw new Error("前回の報告書に週次点検の記録がありません");
  if (count > 1) throw new Error(`${invalid}。報告書に記録が複数あります。`);
  try {
    return count && !jsonl ? readLegacy(body) : readDurations(body);
  } catch {
    throw new Error(invalid);
  }
}

function code(text: string): string {
  return "<code>" + text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll("|", "&#124;").replace(/[\r\n\u2028\u2029]+/g, " ") + "</code>";
}

function label([file, names, occurrence]: TestTime["id"]): string {
  return code([file, ...names].join(" › ") + (occurrence > 1 ? ` (${occurrence})` : ""));
}

export function weeklyModelRules(commit: string, cwd = process.cwd()): Section {
  const heading = "## 未検証のモデルがある規則";
  const config = "config/instruction-rules.cue";
  try {
    // 点検中に origin/main が動いても、所要時間と同じ commit の一覧を読む。
    const options = { cwd, stdio: "pipe", timeout: 15_000 } as const;
    const input = gitOutput(["show", `${commit}:${config}`], options);
    const missing = readCue(["cue:", "-", "-e", "_untested"], { ...options, input }) as Record<string, string[]>;
    const rows = Object.entries(missing).map(([id, models]) => `- ${code(id)}　${models.map(code).join("、")}`);
    if (!rows.length) return { summary: [], details: "" };
    const details = [
      `${heading}（${rows.length} 件）`, "", ...rows, "",
      "1. 規則を 1 つずつ取り上げ、規則あり・なしのリポジトリを 3 つずつ用意してください。",
      "2. 規則を足すきっかけになった失敗を誘う課題を選んでください。なければ `whyline-trials` に作ってください。" +
        "その規則の横にあるモデルごとに、規則あり・なしで同じ課題を同じ回数だけ解かせてください。",
      `3. 規則なしでその失敗が起きたら、\`${config}\` でその規則の \`tested_on\` にモデル名を追加してください。` +
        "起きなければ、規則を消す PR を出してください。",
    ].join("\n");
    return { summary: [`未検証のモデルがある規則 ${rows.length} 件`], details };
  } catch {
    return {
      summary: ["未集計　未検証のモデルがある規則"],
      details: `${heading}\n\n未集計です。点検した commit の \`${config}\` と cue の実行結果を確認してください。`,
    };
  }
}

async function countCommit(cwd: string, commit: string) {
  try {
    // metrics が前回の記録だけを読むときは、行数を数える構文解析器を読み込まない。
    const { sourceLinesAt } = await import("../../modules/external/source-lines.ts");
    return sourceLinesAt(cwd, commit);
  } catch {
    return undefined;
  }
}

async function sourceReport(cwd: string, commit: string, previous?: string): Promise<Section> {
  const summary: string[] = [];
  const heading = "## 製品のコードの行数（SPEC-tbfe）";
  const current = await countCommit(cwd, commit);
  if (!current) return {
    summary: ["未集計　場所ごとの行数"],
    details: `${heading}\n\n未集計です。今回の commit の \`src/\` を確認してください。`,
  };
  const before = !previous ? undefined : previous === commit ? current : await countCommit(cwd, previous);
  if (previous && !before) summary.push("未集計　場所ごとの行数の前回との差");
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
    let action = "";
    if (before && delta > 0 && last === 0) action = "前回 0 行のため増加率なし";
    if (last > 0 && delta * 5 > last) {
      action = "2 割超。理由か、分ける案を書く";
      summary.push(`行数が 2 割を超えて増えた場所　${code(place)}（${last} 行 → ${now} 行）`);
    }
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
  return { summary, details: lines.join("\n") };
}

function testReport(current: WeeklyRun, previous?: Previous): Section {
  const summary: string[] = [];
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
    const rows: { delta: number; test: string; before: string; now: string }[] = [];
    let compared = 0;
    for (const { id, durationMs } of sorted) {
      const last = previous.times.get(JSON.stringify(id));
      if (last === undefined) continue;
      compared++;
      const delta = durationMs - last;
      if (durationMs >= last * increase.factor && delta >= increase.ms) {
        rows.push({ delta, test: label(id), before: last.toFixed(1), now: durationMs.toFixed(1) });
      }
    }
    lines.push(`前回の main \`${previous.commit}\`（${previous.startedAt}）`);
    const change = `前回の ${increase.factor} 倍以上で、${increase.ms} ms 以上増えたテストは ${rows.length} 件です。`;
    if (!compared) {
      lines.push("前回と共通のテストがないため比較しません。");
      summary.push("前回と共通のテストがないため、所要時間の増加は未集計です。");
    } else {
      lines.push(`共通の ${compared} 件のうち、${change}`);
    }
    if (rows.length) {
      rows.sort((a, b) => b.delta - a.delta);
      const top = rows.slice(0, 5);
      summary.push([
        "所要時間が" + change + (rows.length > top.length ? `増加量の上位 ${top.length} 件を示します。` : ""),
        ...top.map(({ test, before, now, delta }) => `  - ${test}　${before} → ${now} ms（+${delta.toFixed(1)} ms）`),
      ].join("\n"));
      lines.push("", "| テスト | 前回 (ms) | 今回 (ms) | 増加 (ms) |", "| --- | ---: | ---: | ---: |",
        ...rows.map(({ test, before, now, delta }) => `| ${test} | ${before} | ${now} | +${delta.toFixed(1)} |`));
    }
  }
  return { summary, details: lines.join("\n") };
}

const failed = "検査に失敗したため、今回の所要時間を `durations.jsonl` に保存しません。";
const more = "詳しい結果は `details.md` にあります。";

function summaryOf(current: WeeklyRun, previous: Previous | undefined, success: boolean, sections: Section[]) {
  const lines = success ? [] : [failed, ""];
  lines.push("## 週次点検", "",
    `- 今回の main \`${current.commit}\`（${current.startedAt}）　\`mise run check\` 全体 ${current.checkMs.toFixed(0)} ms（テスト ${current.tests.length} 件）`);
  if (previous) {
    const time = previous.checkMs === undefined ? "記録なし" : previous.checkMs.toFixed(0) + " ms";
    lines.push(`- 前回の main \`${previous.commit}\`（${previous.startedAt}）　\`mise run check\` 全体 ${time}（テスト ${previous.times.size} 件）`);
  }
  const notes = sections.flatMap(section => section.summary);
  if (notes.length) lines.push("", "### 気をつける点", "", ...notes.map(note => "- " + note));
  else if (success) lines.push("", "気をつける点はありません。");
  return [...lines, "", more, ""].join("\n");
}

function saveReports(history: string, startedAt: string, summary: string, details: string, files: Record<string, string> = {}) {
  const root = join(dirname(history), "whyline-weekly");
  const dir = join(root, startedAt);
  mkdirSync(root, { recursive: true });
  mkdirSync(dir); // 別の点検のファイルを上書きしない。
  const paths: string[] = [];
  function save(name: string, content: string) {
    const path = join(dir, name);
    writeFileSync(path, content);
    paths.push(path);
  }
  save("summary.md", summary);
  save("details.md", details);
  for (const [name, content] of Object.entries(files)) save(name, content);
  return { summary, paths };
}

function lastRun(records: string): Previous | undefined {
  const last = records.trimEnd().split("\n").at(-1);
  return last ? fromRun(JSON.parse(last) as WeeklyRun) : undefined;
}

export async function recordWeekly(history: string, run: WeeklyRun, success: boolean, previous?: Previous, ...extra: Section[]) {
  fromRun(run);
  const tests = run.tests.toSorted((a, b) => b.durationMs - a.durationMs ||
    (JSON.stringify(a.id) < JSON.stringify(b.id) ? -1 : 1));
  const current = { ...run, tests };
  const records = existsSync(history) ? readFileSync(history, "utf8") : "";
  const before = previous ?? lastRun(records);
  const sections = [testReport(current, before), await sourceReport(dirname(history), current.commit, before?.commit), ...extra];
  const summary = summaryOf(current, before, success, sections);
  const details = sections.map(section => section.details).filter(Boolean).join("\n\n") + "\n";
  const report = saveReports(history, current.startedAt, summary, details, Object.assign({}, ...sections.map(section => section.files), success && { "durations.jsonl": durations(current) }) as Record<string, string>);
  if (success) {
    const separator = records && !records.endsWith("\n") ? "\n" : "";
    appendFileSync(history, separator + JSON.stringify(current) + "\n");
  }
  return report;
}

async function audit(args: string[]): Promise<void> {
  if (args.length && (args.length !== 2 || args[0] !== "--previous" || !args[1] || args[1].startsWith("-"))) {
    throw new Error("使い方: mise run audit:weekly -- --previous <前回の durations.jsonl または報告書>");
  }
  const previous = args.length ? readPrevious(args[1]) : undefined;
  const gitDir = gitOutput(["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim();
  const history = join(gitDir, weeklyHistory);
  const dir = mkdtempSync(join(tmpdir(), "whyline-weekly-"));
  try {
    // 要件の一覧だけが出せなくても、点検は続ける。
    const requirements = 'mise exec -- node src/main.ts query requirements > "$WHYLINE_WEEKLY_DIR/requirements.jsonl" || true';
    // Stamp the actual worktree revision just after setup, before check starts.
    const setup = `mise run setup && { ${requirements}; } && ${headCommand} > "$WHYLINE_WEEKLY_DIR/commit"`;
    const { weeklyEnv } = await import("./weekly-reporter.ts");
    // macOS の一時フォルダーはリンクなので、Linux の点検でもリンクにして、macOS でだけ落ちるテストに気づけるようにする。
    mkdirSync(join(dir, "tmp"));
    const link = join(dir, "tmp-link");
    symlinkSync("tmp", link);
    const started = new Date();
    const result = spawnSync("mise", ["run", "--at", "origin/main", "--at-setup", setup, "--continue-on-error", "all-checks"], {
      env: { ...weeklyEnv(dir), TMPDIR: link }, stdio: ["inherit", 2, 2],
    });
    const end = Date.now();
    if (result.error) throw result.error;
    if (result.status === null) throw new Error(`週次点検が中断されました: ${result.signal}`);
    process.exitCode = result.status;
    const stamp = join(dir, "commit");
    // mtime rounds to the nearest millisecond but Date.now truncates, so a fast check could end before it started.
    const start = existsSync(stamp) ? new Date(Math.floor(statSync(stamp).mtimeMs)) : started;
    const startedAt = start.toISOString();
    let report;
    try {
      if (!existsSync(stamp)) throw new Error("origin/main の準備が完了していません");
      if (!existsSync(join(dir, "whyline-ms"))) throw new Error("whyline check の所要時間がありません");
      if (!existsSync(join(dir, "tests.jsonl"))) throw new Error("テストごとの所要時間がありません");
      const commit = readFileSync(stamp, "utf8").trim();
      const checkMs = end - start.getTime();
      const whylineCheckMs = JSON.parse(readFileSync(join(dir, "whyline-ms"), "utf8")) as number;
      const tests = readFileSync(join(dir, "tests.jsonl"), "utf8").trim().split("\n").flatMap(line => JSON.parse(line) as TestTime[]);
      const { weeklyViewpoints } = await import("./weekly-viewpoints.ts");
      const { weeklyPriority } = await import("./weekly-priority.ts");
      const { weeklyIssues } = await import("./weekly-issues.ts");
      const { weeklyWords } = await import("./weekly-words.ts");
      const { weeklyMilestones } = await import("./weekly-milestones.ts");
      const { weeklyEditHook } = await import("./weekly-edit-hook.ts");
      report = await recordWeekly(history, {
        version: 1, ref: "origin/main", commit, startedAt, checkMs, whylineCheckMs, tests,
      }, result.status === 0, previous, weeklyPriority(end), weeklyIssues(end), weeklyWords(end, commit), weeklyMilestones(join(dir, "requirements.jsonl")), weeklyViewpoints(commit), weeklyModelRules(commit), weeklyEditHook());
    } catch (error) {
      if (result.status === 0) throw error;
      // 検査が計測の途中で止まっても、次回と比べられないことを明記する。
      const reason = error instanceof Error ? error.message : String(error);
      const summary = [failed, "", `開始日時 ${startedAt}`, "", "所要時間は未集計です。", "", more, ""].join("\n");
      report = saveReports(history, startedAt, summary, `${failed}\n\n${code(reason)}\n`);
    }
    process.stdout.write(report.summary);
    for (const path of report.paths) console.error(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    await audit(process.argv.slice(2));
  } catch (error) {
    console.error("テストの所要時間を記録できません:", error instanceof Error ? error.message : error);
    process.exitCode ||= 1;
  }
}
