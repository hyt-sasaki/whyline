import { readdirSync } from "node:fs";
import { basename, join, normalize } from "node:path";
import { ledgerFiles } from "../../../src/kernel/ledger-files.ts";
import { requirementStates } from "../../../src/kernel/requirement-state.ts";
import { readCue } from "../../modules/external/cue.ts";
import { git } from "../../modules/external/git.ts";
import { whylineUsage } from "../../modules/external/whyline-usage.ts";
import type { Api } from "../../modules/github/api.ts";
import { sha } from "../../modules/github/responses.ts";
import { readAssignments, tableFile, type Assignments } from "./assignments.ts";
import { dailyCommits, readHistory, type Counts, type DailyCommits, type History } from "./history.ts";
import { limitTrends, type LimitTrend } from "./limits.ts";

type Spec = { serves?: readonly string[]; mark?: "undecided" | "may" };
export type Requirement = Spec & {
  id: string;
  goal: string;
  statement: string;
  files: string[];
  state: "pending" | "manual" | "confirmed" | "tested" | "planned" | "untested";
  /** 要件と、つながる仕様のすべてに、やることが残っていない。 */
  done: boolean;
  /** つながる仕様のほかに、要件自身にもやることが残っている。 */
  own: boolean;
  specs: string[];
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

// 分数と「残りの要件」の両方が、ここで求めた残りを使う。
function judge(reqs: Requirement[], goal?: string) {
  const units = reqs.filter(r => (goal === undefined || r.goal === goal) && !r.serves?.length && r.mark !== "may");
  // 別の目的の仕様もつながるので、目的で絞る前の一覧から探す。
  const rest = units.filter(r => !r.done).map(requirement =>
    ({ requirement, own: requirement.own, specs: reqs.filter(spec => !spec.done && requirement.specs.includes(spec.id)) }));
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
  const usage = whylineUsage(process.cwd());
  const commands = [...new Set(usage.map(command => command.split(" ")[1]))];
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
  return { head, commands, assignments, requirements: requirements(ledger, files.filter(evidence), usage.join(" | "), assignments) };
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
  // 過去の Spec は要件を束ねる見出しで、goal を持たない。
  const nodes = Object.entries(items).flatMap(([id, item]) => item.kind === "Spec" && !("goal" in item) ? [] : [{ id, ...item }]);
  const waitingIds = new Set(Object.keys(waiting).filter(id => waiting[id]));
  const rows = new Map(requirementStates(nodes, waitingIds, paths.toSorted().map(path => ({ path, req: basename(path).split(".")[0] })))
    .map(row => [row.id, row]));
  // 「whyline query impact」があっても「whyline query roadmap」があるとは限らない。
  const commands = [...usage.matchAll(/\bwhyline [\w-]+(?: [\w-]+)*/g)].map(match => match[0]);
  return nodes.flatMap(item => {
    const row = rows.get(item.id);
    if (!row || !("goal" in item)) return [];
    const { id, goal, statement, done, specs, tests: files } = row;
    const parent = items[goal];
    const entry = places.get(id)?.entry;
    const absent = entry !== undefined && entries.get(entry) === "cli" && !commands.includes(entry);
    // 地図は、決まっていない仕様にも確かめ方とテストの有無を示す。テストがなければ、作り始めていないものを「未実装」とする。
    const state = row.state === "pending" || row.state === "confirmed" ? row.state : item.verify === "manual" ? "manual" : files.length ? "tested" :
      parent?.kind !== "Goal" || parent.status !== "active" || absent ? "planned" : "untested";
    const own = row.state === "pending" || row.state === "undecided" || row.state === "manual" || row.state === "untested";
    return [{ id, goal, statement, files, state, done, own, specs, serves: item.serves, mark: item.mark }];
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
