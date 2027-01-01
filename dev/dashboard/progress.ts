import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { basename, join, normalize } from "node:path";
import { ledgerFiles } from "../../src/kernel/ledger-files.ts";
import { readCue } from "../external/cue.ts";
import { git } from "../external/git.ts";
import type { Api } from "../github/api.ts";
import { readAssignments, tableFile, type Assignments } from "./assignments.ts";
import { dailyCommits, readHistory, type Counts, type DailyCommits, type History } from "./history.ts";
import { limitTrends, type LimitTrend } from "./limits.ts";
import { sha } from "./turn.ts";

type Spec = { serves?: readonly string[]; mark?: "undecided" | "may" };
export type Requirement = Spec & {
  id: string;
  goal: string;
  statement: string;
  files: string[];
  state: "pending" | "manual" | "confirmed" | "tested" | "planned" | "untested";
};
export type Project = {
  // テストだけが渡す。省くと定義ファイルの状態を使う。
  goalStatus?: Record<string, string>;
  head: string;
  commands: string[];
  assignments: Assignments;
  requirements: Requirement[];
  history: History;
  limits: LimitTrend[];
};

function verified(r: Requirement) {
  return r.mark !== "undecided" && (r.state === "tested" || r.state === "confirmed");
}

// 分数と「残りの要件」の両方が、ここで求めた残りを使う。own は、要件自身が残っているかどうか。
function judge(reqs: Requirement[], goal?: string) {
  // 別の目的の仕様や、複数の要件に共通する仕様もある。目的で絞る前に、要件ごとにまとめる。
  const specs = new Map<string, Requirement[]>();
  for (const spec of reqs) {
    if (spec.mark === "may") continue;
    for (const id of spec.serves ?? []) specs.set(id, [...specs.get(id) ?? [], spec]);
  }
  const units = reqs.filter(r => (goal === undefined || r.goal === goal) && !r.serves?.length && r.mark !== "may");
  const rest = units.flatMap(requirement => {
    const linked = specs.get(requirement.id);
    // 仕様で確かめる要件には専用の検査ファイルを求めない。自身の実装待ちや手動確認は残る。
    const own = requirement.state === "pending" || requirement.state === "manual" || !linked && !verified(requirement);
    const unfinished = (linked ?? []).filter(spec => !verified(spec));
    return own || unfinished.length ? [{ requirement, own, specs: unfinished }] : [];
  });
  return { units, rest };
}
export const remaining = (reqs: Requirement[], goal: string) => judge(reqs, goal).rest;

export function count(reqs: Requirement[], goal?: string): Counts {
  const { units, rest } = judge(reqs, goal);
  return { reqTotal: units.length, counted: units.length - rest.length };
}

function readLedger(files: string[]): Ledger {
  return readCue([...files, "-e", "{items: nodes, waiting: pending}"], {
    stdio: ["ignore", "pipe", "pipe"],
  }) as Ledger;
}

const evidence = (path: string) => /^acceptance\/.*\.test\.ts$|^rules\/[^/]+\.rq$/s.test(path);

export function progressHistory(commits: DailyCommits, assignments: Assignments, cwd?: string) {
  return readHistory(commits, (ledger, paths) => {
    // コマンドの有無は「未実装」と「未テスト」の区別に使う。どちらも分母だけに入る。
    const data = readLedger(ledger);
    const reqs = requirements(data, paths.filter(evidence), "", assignments);
    return new Map(Object.keys(data.items).filter(id => data.items[id].kind === "Goal")
      .map(id => [id, count(reqs, id)]));
  }, cwd);
}

// Pages の生成には Node と CUE だけがある。テストも規則も実行せず、同じ REQ の複数ファイルをまとめる。
export function currentProject() {
  const head = git(process.cwd(), "rev-parse", "HEAD");
  const usage = spawnSync(process.execPath, ["src/main.ts"], { encoding: "utf8", timeout: 15_000 });
  if (usage.error || usage.signal || usage.status !== 2) throw new Error("whyline の使い方を取得できません。");
  const commands = [...new Set([...usage.stderr.matchAll(/\bwhyline ([\w-]+)/g)].map(m => m[1]))];
  if (!commands.length) throw new Error("whyline の使い方からコマンドを読み取れません。");
  // 割り当て表は readAssignments で一度だけ読む。
  const definitions = ledgerFiles("ledger").filter(file => file !== normalize(tableFile));
  const ledger = readLedger(definitions);
  const files: string[] = [];
  for (const dir of ["acceptance", "rules"]) {
    for (const file of readdirSync(dir, { recursive: dir === "acceptance", withFileTypes: true })) {
      if (file.isFile()) files.push(join(file.parentPath, file.name).replaceAll("\\", "/"));
    }
  }
  const assignments = readAssignments();
  return { head, commands, assignments, requirements: requirements(ledger, files.filter(evidence), usage.stderr, assignments) };
}

// 履歴は 1 回だけたどり、要件と行数の推移の両方で使う。
export function project(): Project {
  const now = currentProject();
  const commits = dailyCommits(now.head);
  return { ...now, history: progressHistory(commits, now.assignments), limits: limitTrends(commits.days) };
}

type Ledger = {
  items: Record<string,
    (Spec & { kind: "Req" | "Spec"; goal: string; statement: string; verify: "test" | "rule" | "manual" }) |
    { kind: "Spec"; reqs: readonly string[] } |
    { kind: "Goal"; status: string; confirmed?: readonly string[] } |
    { kind: "Group" | "Decision" | "Characteristic" }>;
  waiting: Record<string, boolean>;
};

export function requirements({ items, waiting }: Ledger, paths: string[], usage: string, { entries, places }: Assignments): Requirement[] {
  const filesById = Map.groupBy(paths, path => basename(path).split(".")[0]);
  // 「whyline query impact」があっても「whyline query roadmap」があるとは限らない。
  const commands = [...usage.matchAll(/\bwhyline [\w-]+(?: [\w-]+)*/g)].map(match => match[0]);
  return Object.entries(items).flatMap(([id, item]) => {
    // 過去の Spec は要件を束ねる見出しで、goal を持たない。
    if (!("goal" in item)) return [];
    const { goal, statement, serves, mark } = item;
    const parent = items[goal];
    const entry = places.get(id)?.entry;
    const absent = entry !== undefined && entries.get(entry) === "cli" && !commands.includes(entry);
    const files = (filesById.get(id) ?? []).sort();
    const manual = parent?.kind === "Goal" && parent.confirmed?.includes(id) ? "confirmed" : "manual";
    const state = waiting[id] ? "pending" : item.verify === "manual" ? manual : files.length ? "tested" :
      parent?.kind !== "Goal" || parent.status !== "active" || absent ? "planned" : "untested";
    return [{ id, goal, statement, files, state, serves, mark }];
  });
}

type CheckRun = {
  name: string; head_sha: string; app: { slug: string }; status: string; conclusion: string | null;
  started_at: string | null; completed_at: string | null;
};
export type MainCheck = { status: "成功" | "失敗" | "実行中" | "結果待ち" | "取得不可"; at: number | null };

// 最新の main が先に進んでいても、手元でページを作っているコミットの検査だけを使う。
export function mainCheck(api: Api, head: string): MainCheck {
  const missing: MainCheck = { status: "取得不可", at: null };
  if (!sha.test(head)) return missing;
  try {
    const result = api("GET", `commits/${head}/check-runs?check_name=check&filter=latest&per_page=100`) as {
      total_count: number; check_runs: CheckRun[];
    };
    if (result.total_count !== result.check_runs.length) return missing;
    const runs = result.check_runs.filter(r => r.head_sha === head && r.name === "check" && r.app?.slug === "github-actions");
    if (!runs.length) return { status: "結果待ち", at: null };
    if (runs.length !== 1) return missing;
    const [run] = runs;
    const completed = run.status === "completed";
    const at = Date.parse((completed ? run.completed_at : run.started_at) ?? "");
    if (!completed) return { status: run.status === "in_progress" ? "実行中" : "結果待ち", at: Number.isFinite(at) ? at : null };
    if (!Number.isFinite(at)) return missing;
    if (run.conclusion === "success") return { status: "成功", at };
    if (run.conclusion === "failure" || run.conclusion === "timed_out") return { status: "失敗", at };
    return { status: "結果待ち", at };
  } catch {
    return missing;
  }
}
