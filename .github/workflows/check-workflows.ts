import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const guide = ".github/workflows/AGENTS.md";
const publisher = { file: "cross-review.yml", job: "publish-status" };
const check = { file: "check.yml", job: "check" };
type RequiredNames = { checkJob: string; reviewStatus: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label} がオブジェクトではありません`);
  return value;
}

function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} が一覧ではありません`);
  return value;
}

function requiredNames(): RequiredNames {
  const file = "required-checks.json";
  const { checkJob, reviewStatus } = record(JSON.parse(readFileSync(join(import.meta.dirname, file), "utf8")), file);
  if (typeof checkJob !== "string" || !checkJob.trim() || typeof reviewStatus !== "string" || !reviewStatus.trim()) {
    throw new Error(file + " に必須チェックの名前がありません");
  }
  if (checkJob === reviewStatus) throw new Error(file + " の必須チェックの名前が重複しています");
  return { checkJob, reviewStatus };
}

async function branchRules(args: string[]): Promise<unknown> {
  if (args.length === 2 && args[0] === "--rules" && args[1]) {
    return JSON.parse(readFileSync(args[1], "utf8"));
  }
  if (args.length !== 0) throw new Error("使い方: check-workflows.ts [--rules <API 応答の JSON>]");

  const repo = process.env.GITHUB_REPOSITORY ?? "hyt-sasaki/whyline";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("GITHUB_REPOSITORY は owner/repo の形にしてください");
  const headers = new Headers({ Accept: "application/vnd.github+json" });
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`https://api.github.com/repos/${repo}/rules/branches/main`, {
    headers, redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`main の ruleset が読めません（HTTP ${response.status}）`);
  return response.json();
}

function requiredContexts(value: unknown): Set<string> {
  const contexts = new Set<string>();
  for (const item of array(value, "main の ruleset の応答")) {
    const rule = record(item, "ruleset のルール");
    if (rule.type !== "required_status_checks") continue;
    const parameters = record(rule.parameters, "必須チェックの設定");
    for (const item of array(parameters.required_status_checks, "必須チェック")) {
      const context = record(item, "必須チェックの項目").context;
      if (typeof context !== "string") throw new Error("必須チェックの名前がありません");
      contexts.add(context);
    }
  }
  return contexts;
}

function prWorkflow(value: unknown): boolean {
  const events = typeof value === "string" ? [value] : Array.isArray(value) ? value : Object.keys(record(value ?? {}, "on"));
  return events.includes("pull_request") || events.includes("pull_request_review");
}

function violations(file: string, required: Set<string>, names: RequiredNames): string[] {
  const json = execFileSync("cue", ["export", "--out", "json", join(import.meta.dirname, file)], {
    encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "pipe"],
  });
  const workflow = record(JSON.parse(json), file);
  const checksPr = prWorkflow(workflow.on);
  const problems: string[] = [];
  const jobs = record(workflow.jobs, file + " の jobs");
  for (const entry of [check, publisher]) {
    if (file === entry.file && (!checksPr || !Object.hasOwn(jobs, entry.job))) {
      problems.push('必須チェックを出す job が見つかりません: ' + entry.file + '/' + entry.job);
    }
  }
  for (const [id, value] of Object.entries(jobs)) {
    const job = record(value, `${file} の job ${id}`);
    const name = job.name ?? id;
    if (typeof name !== "string") throw new Error(`${file} の job ${id} の name が文字列ではありません`);
    // publish-status の check run は、状態を書いたかだけを示す。
    const context = file === publisher.file && id === publisher.job ? names.reviewStatus : name;
    const location = `${file}: job \`${name}\``;
    if (file === check.file && id === check.job && name !== names.checkJob) {
      problems.push(location + " の名前は required-checks.json の " + names.checkJob + " と一致しません。");
    }
    if (checksPr && !required.has(context)) {
      problems.push(`${location} の \`${context}\` は必須の検査に入っていません。差分で判定できてマージを止める検査なら、管理者に ruleset への追加を頼んでください。それ以外はPR の CI に置かないでください（${guide}）。`);
    }
    const reason = `に continue-on-error があります。必須の検査なら削除し、警告だけならPR の CI に置かないでください（${guide}）。`;
    if (Object.hasOwn(job, "continue-on-error")) problems.push(`${location} ${reason}`);
    array(job.steps ?? [], `${location} の steps`).forEach((step, index) => {
      if (Object.hasOwn(record(step, `${location} の step ${index + 1}`), "continue-on-error")) {
        problems.push(`${location} の step ${index + 1} ${reason}`);
      }
    });
  }
  return problems;
}

try {
  const required = requiredContexts(await branchRules(process.argv.slice(2)));
  const files = readdirSync(import.meta.dirname).filter((name) => /\.ya?ml$/.test(name)).sort();
  if (!files.includes(check.file) || !files.includes(publisher.file)) {
    throw new Error("必須チェックを出す workflow が見つかりません");
  }
  const names = requiredNames();

  const problems = files.flatMap((file) => violations(file, required, names));
  for (const line of problems) console.error(line);
  if (problems.length === 0) console.log(`workflow の照合: ${files.length} 件、違反 0 件`);
  process.exitCode = problems.length === 0 ? 0 : 1;
} catch (error) {
  console.error(`workflow を照合できません: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
