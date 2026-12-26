import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { ledgerFiles } from "../../src/kernel/ledger-files.ts";
import type { Api } from "../roadmap-github.ts";
import { sha } from "./turn.ts";

export type Project = {
  head: string;
  commands: string[];
  requirements: { goal: string; tested: boolean }[];
};

// Pages の生成には Node と CUE だけがある。テストも規則も実行せず、同じ REQ の複数ファイルをまとめる。
export function project(): Project {
  const options = { encoding: "utf8", timeout: 15_000 } as const;
  const head = execFileSync("git", ["rev-parse", "HEAD"], options).trim();
  const usage = spawnSync(process.execPath, ["src/main.ts"], options);
  if (usage.error || usage.signal || usage.status !== 2) throw new Error("whyline の使い方を取得できません。");
  const commands = [...new Set([...usage.stderr.matchAll(/\bwhyline ([\w-]+)/g)].map(m => m[1]))];
  if (!commands.length) throw new Error("whyline の使い方からコマンドを読み取れません。");
  const ledger = JSON.parse(execFileSync("cue", [
    "export", ...ledgerFiles("ledger"), "-e", "{items: nodes, waiting: pending}",
  ], options)) as Ledger;
  const tested = new Set<string>();
  for (const [dir, suffix] of [["acceptance", ".test.ts"], ["rules", ".rq"]]) {
    for (const file of readdirSync(dir, { recursive: dir === "acceptance", withFileTypes: true })) {
      if (file.isFile() && file.name.endsWith(suffix)) tested.add(file.name.split(".")[0]);
    }
  }
  return { head, commands, requirements: requirements(ledger, tested) };
}

type Ledger = {
  items: Record<string,
    { kind: "Req"; goal: string; verify: "test" | "rule" | "manual" } |
    { kind: "Goal" | "Spec" | "Decision" | "Characteristic" }>;
  waiting: Record<string, boolean>;
};

export function requirements({ items, waiting }: Ledger, tested: Set<string>): Project["requirements"] {
  return Object.entries(items).flatMap(([id, item]) => item.kind === "Req" ? [{
    goal: item.goal, tested: !waiting[id] && item.verify !== "manual" && tested.has(id),
  }] : []);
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
