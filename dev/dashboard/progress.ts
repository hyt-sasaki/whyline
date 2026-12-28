import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { basename, join, normalize } from "node:path";
import { ledgerFiles } from "../../src/kernel/ledger-files.ts";
import type { Api } from "../github/api.ts";
import { readAssignments, tableFile, type Assignments } from "./assignments.ts";
import { readHistory, type Counts, type History } from "./history.ts";
import { sha } from "./turn.ts";

export type Requirement = {
  id: string;
  goal: string;
  statement: string;
  files: string[];
  state: "pending" | "manual" | "confirmed" | "tested" | "planned" | "untested";
};
export type Project = {
  head: string;
  commands: string[];
  assignments: Assignments;
  requirements: Requirement[];
  history: History;
};

export function count(reqs: Requirement[]): Counts {
  return { reqTotal: reqs.length, counted: reqs.filter(r => r.state === "tested" || r.state === "confirmed").length };
}

function readLedger(files: string[]): Ledger {
  return JSON.parse(execFileSync("cue", ["export", ...files, "-e", "{items: nodes, waiting: pending}"], {
    encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "pipe"],
  }));
}

const evidence = (path: string) => /^acceptance\/.*\.test\.ts$|^rules\/[^/]+\.rq$/s.test(path);

export function progressHistory(head: string, assignments: Assignments, cwd?: string) {
  return readHistory(head, (ledger, paths) => {
    // コマンドの有無は「未実装」と「未テスト」の区別に使う。どちらも分母だけに入る。
    const data = readLedger(ledger);
    const reqs = requirements(data, paths.filter(evidence), "", assignments);
    const byGoal = Map.groupBy(reqs, r => r.goal);
    return new Map(Object.keys(data.items).filter(id => data.items[id].kind === "Goal")
      .map(id => [id, count(byGoal.get(id) ?? [])]));
  }, cwd);
}

// Pages の生成には Node と CUE だけがある。テストも規則も実行せず、同じ REQ の複数ファイルをまとめる。
export function project(): Project {
  const options = { encoding: "utf8", timeout: 15_000 } as const;
  const head = execFileSync("git", ["rev-parse", "HEAD"], options).trim();
  const usage = spawnSync(process.execPath, ["src/main.ts"], options);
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
  return { head, commands, assignments, requirements: requirements(ledger, files.filter(evidence), usage.stderr, assignments),
    history: progressHistory(head, assignments) };
}

type Ledger = {
  items: Record<string,
    { kind: "Req" | "Spec"; goal: string; statement: string; verify: "test" | "rule" | "manual" } |
    { kind: "Goal"; status: string; confirmed?: readonly string[] } |
    { kind: "Group" | "Decision" | "Characteristic" }>;
  waiting: Record<string, boolean>;
};

export function requirements({ items, waiting }: Ledger, paths: string[], usage: string, { entries, places }: Assignments): Requirement[] {
  const filesById = Map.groupBy(paths, path => basename(path).split(".")[0]);
  // 「whyline query impact」があっても「whyline query roadmap」があるとは限らない。
  const commands = [...usage.matchAll(/\bwhyline [\w-]+(?: [\w-]+)*/g)].map(match => match[0]);
  return Object.entries(items).flatMap(([id, item]) => {
    // 仕様も 1 件と数える。要件の数で数えるのは #347。
    if (item.kind !== "Req" && item.kind !== "Spec") return [];
    const { goal, statement } = item;
    const parent = items[goal];
    const entry = places.get(id)?.entry;
    const absent = entry !== undefined && entries.get(entry) === "cli" && !commands.includes(entry);
    const files = (filesById.get(id) ?? []).sort();
    const manual = parent?.kind === "Goal" && parent.confirmed?.includes(id) ? "confirmed" : "manual";
    const state = waiting[id] ? "pending" : item.verify === "manual" ? manual : files.length ? "tested" :
      parent?.kind !== "Goal" || parent.status !== "active" || absent ? "planned" : "untested";
    return [{ id, goal, statement, files, state }];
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
