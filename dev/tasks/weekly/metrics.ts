import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readPrevious, weeklyHistory, type WeeklyRun } from "./audit-weekly.ts";
import { gitOutput } from "../../modules/external/git.ts";
import { github, list } from "../../modules/github/api.ts";
import { sha, type Issue } from "../../modules/github/responses.ts";
import { webUrl } from "../../modules/github/web.ts";

type Timing = Pick<WeeklyRun, "commit" | "startedAt" | "checkMs" | "whylineCheckMs">;
const week = 7 * 24 * 60 * 60 * 1000;
const requiredLabels = ["inconsistency", "gate-override"] as const;

function timestamp(value: unknown, source: string): number {
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  if (typeof value !== "string" || !Number.isFinite(ms) ||
      new Date(ms).toISOString().replace(".000Z", "Z") !== value.replace(".000Z", "Z")) {
    throw new Error(`${source} の日時が不正です。`);
  }
  if (ms > Date.now()) throw new Error(`${source} の日時が集計時点より後です。`);
  return ms;
}

// 日本時間の日付を UTC の日付として扱い、実行環境のタイムゾーンに依存させない。
function monday(ms: number): number {
  const date = new Date(ms + 9 * 60 * 60 * 1000);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.setUTCHours(0, 0, 0, 0);
}

function checkLabels(): void {
  // 未登録のラベルで Issue を絞り込んでも、該当 0 件と区別できない。
  const missing = new Set<string>(requiredLabels);
  for (const label of list<{ name: string }>(github, "labels")) {
    if (typeof label?.name !== "string" || !label.name.trim()) {
      throw new Error("GitHub のラベル一覧を読み取れません。");
    }
    missing.delete(label.name);
  }
  if (missing.size) {
    throw new Error(`ラベル ${[...missing].join("、")} が未登録です。` +
      `管理者は ${webUrl}/labels で不足しているラベルを作成してください。`);
  }
}

function counts(label: typeof requiredLabels[number]): Map<number, number> {
  const merged = label === "gate-override";
  const path = `issues?state=${merged ? "closed" : "all"}&labels=${label}&sort=created&direction=asc`;
  const seen = new Map<number, number>();
  const weeks = new Map<number, number>();
  // Issues API は PR も返す。PR の日時にはマージした時刻だけを使う。
  for (const item of list<Pick<Issue, "number" | "created_at" | "pull_request">>(github, path)) {
    const number = item.number;
    if (!Number.isSafeInteger(number) || number < 1) throw new Error(`${label} の番号が不正です。`);
    if (Object.hasOwn(item, "pull_request") !== merged) continue;
    const date = merged ? item.pull_request?.merged_at : item.created_at;
    if (merged && date === null) continue;
    const at = timestamp(date, `#${number}`);
    if (seen.has(number)) {
      if (seen.get(number) !== at) throw new Error(`#${number} の日時が一致しません。`);
      continue;
    }
    seen.set(number, at);
    const start = monday(at);
    weeks.set(start, (weeks.get(start) ?? 0) + 1);
  }
  return weeks;
}

function* timings(files: string[]): Generator<Timing> {
  for (const file of files) yield fromReport(file);
  const dir = gitOutput(["rev-parse", "--git-common-dir"]).trim();
  let history: string;
  try {
    history = readFileSync(join(dir, weeklyHistory), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (!history.trim()) return;
  for (const [index, line] of history.trimEnd().split("\n").entries()) {
    let run: WeeklyRun;
    try {
      run = JSON.parse(line) as WeeklyRun;
      if (run.version !== 1 || run.ref !== "origin/main" || !Array.isArray(run.tests) || !run.tests.length) {
        throw new Error();
      }
    } catch {
      throw new Error(`${weeklyHistory} の ${index + 1} 行目が不正です。`);
    }
    yield run;
  }
}

function fromReport(file: string): Timing {
  let record: ReturnType<typeof readPrevious>;
  try {
    record = readPrevious(file);
  } catch {
    throw new Error(`${file} から点検記録を読み取れません。成功した点検の durations.jsonl か、末尾の隠しコメントを含む以前の報告書を渡してください。`);
  }
  const { commit, startedAt, checkMs, whylineCheckMs } = record;
  if (checkMs === undefined || whylineCheckMs === undefined) {
    throw new Error(`${file} の点検記録に対応する所要時間を 1 件に特定できません。`);
  }
  return { commit, startedAt, checkMs, whylineCheckMs };
}

function durations(files: string[]) {
  const seen = new Map<string, string>();
  const weeks = new Map<number, { count: number; latest: string; cells: string }>();
  for (const { commit, startedAt, checkMs, whylineCheckMs } of timings(files)) {
    if (typeof commit !== "string" || !sha.test(commit) ||
        ![checkMs, whylineCheckMs].every(ms => Number.isFinite(ms) && ms >= 0)) {
      throw new Error("週次点検の commit または所要時間が不正です。");
    }
    const at = timestamp(startedAt, "週次点検");
    // 開始日時が同じ別の点検は commit 順にして、入力順で結果が変わらないようにする。
    const key = `${new Date(at).toISOString()}/${commit}`;
    // 報告書と同じく 1 ms 単位で照合し、履歴と報告書に同じ点検があっても 1 回とする。
    const cells = `${whylineCheckMs.toFixed(0)} | ${checkMs.toFixed(0)}`;
    if (seen.has(key)) {
      if (seen.get(key) !== cells) throw new Error(`${startedAt} の同じ点検で所要時間が一致しません。`);
      continue;
    }
    seen.set(key, cells);
    const start = monday(at);
    const previous = weeks.get(start);
    if (!previous || key > previous.latest) {
      weeks.set(start, { count: (previous?.count ?? 0) + 1, latest: key, cells });
    } else {
      previous.count++;
    }
  }
  return weeks;
}

const reportHelp = "別のクローンの点検も `mise run metrics -- durations.jsonl` で集計できます。" +
  "以前の報告書を渡すときは、末尾の隠しコメントまで保存してください。";

function metrics(files: string[]): string {
  checkLabels();
  const runs = durations(files);
  const missed = counts("inconsistency");
  const overrides = counts("gate-override");
  const current = monday(Date.now());
  const first = Math.min(current - week, ...missed.keys(), ...overrides.keys(), ...runs.keys());
  const lines = [
    "## 週ごとの検査結果",
    "",
    "週の始まりは日本時間の月曜 0 時です。先週と今週は記録がなくても表示し、今週は集計時点までを数えます。",
    "",
    "| 週の開始日 | 漏れた不整合（件） | 止めすぎ（件） | 点検記録（回） | `whyline check` (ms) | `mise run check` (ms) |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (let start = first; start <= current; start += week) {
    const run = runs.get(start);
    const date = new Date(start).toISOString().slice(0, 10);
    lines.push(`| ${date} | ${missed.get(start) ?? 0} | ${overrides.get(start) ?? 0} | ${run?.count ?? 0} | ${run?.cells ?? "記録なし | 記録なし"} |`);
  }
  lines.push("",
    "- 集計時点で `inconsistency` が付いた Issue は作成週、`gate-override` が付いたマージ済み PR はマージ週に、番号ごとに 1 件と数えます。",
    "- `mise run audit:weekly` で成功した点検を開始週でまとめ、週内で最後に開始した点検の所要時間を示します。commit と開始日時が同じなら 1 回と数えます。",
    "- " + reportHelp);
  return lines.join("\n");
}

try {
  const files = process.argv.slice(2);
  const usage = "使い方: mise run metrics [-- durations.jsonl ...]";
  if (files.length === 1 && files[0] === "--help") {
    console.log(usage);
    console.log(`集計には GitHub の ${requiredLabels.join(" と ")} ラベルが必要です。`);
    console.log("gh で Issue と PR を取得し、手元の週次点検の履歴と合わせて集計します。");
    console.log(reportHelp);
  } else {
    if (files.some(file => file.startsWith("-"))) throw new Error(usage);
    console.log(metrics(files));
  }
} catch (error) {
  console.error("週ごとの検査結果を集計できません:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
