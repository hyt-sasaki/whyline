import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { array, integrationDiff, readYaml, record, registry, repo as defaultRepo, requiredSources } from "./required-checks.ts";

const guide = ".github/workflows/AGENTS.md";
const prCommands = new Set(["mise run setup", "mise run check:ci"]);

async function branchRules(args: string[]): Promise<unknown> {
  if (args.length === 2 && args[0] === "--rules" && args[1]) {
    return JSON.parse(readFileSync(args[1], "utf8"));
  }
  if (args.length !== 0) throw new Error("使い方: check-workflows.ts [--rules <API 応答の JSON>]");

  const repo = process.env.GITHUB_REPOSITORY ?? defaultRepo;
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

function requiredContexts(value: unknown): Map<string, string | undefined> {
  const contexts = new Map<string, string | undefined>();
  for (const item of array(value, "main の ruleset の応答")) {
    const rule = record(item, "ruleset のルール");
    if (rule.type !== "required_status_checks") continue;
    const parameters = record(rule.parameters, "必須チェックの設定");
    for (const item of array(parameters.required_status_checks, "必須チェック")) {
      const check = record(item, "必須チェックの項目");
      const context = check.context;
      if (typeof context !== "string") throw new Error("必須チェックの名前がありません");
      // 複数の規則に同じ名前があれば、最初の不一致を残す。
      if (contexts.get(context) === undefined) contexts.set(context, integrationDiff(check.integration_id));
    }
  }
  return contexts;
}

function workflowEvents(value: unknown): unknown[] {
  return typeof value === "string" ? [value] : Array.isArray(value) ? value : Object.keys(record(value ?? {}, "on"));
}

function canWriteStatus(permissions: unknown): boolean {
  if (typeof permissions === "string") return permissions === "write-all";
  return record(permissions ?? {}, "permissions").statuses === "write";
}

type SourceJobs = Map<string, { name: string; checksPr: boolean }>;

function inspectWorkflow(file: string, sourceJobs: SourceJobs): string[] {
  const workflow = readYaml(join(import.meta.dirname, file), file);
  const events = workflowEvents(workflow.on);
  const checksPr = ["pull_request", "pull_request_target", "pull_request_review"].some(event => events.includes(event));
  const problems: string[] = [];
  const jobs = record(workflow.jobs, file + " の jobs");
  for (const [id, value] of Object.entries(jobs)) {
    const job = record(value, `${file} の job ${id}`);
    const name = job.name ?? id;
    if (typeof name !== "string") throw new Error(`${file} の job ${id} の name が文字列ではありません`);
    const location = `${file}: job \`${name}\``;
    // job に permissions があれば、workflow 全体の設定を丸ごと置き換える。
    if (checksPr || (events.includes("workflow_run") && canWriteStatus(job.permissions ?? workflow.permissions))) {
      sourceJobs.set(`${file}/${id}`, { name, checksPr });
    }
    const reason = `に continue-on-error があります。必須の検査なら削除し、警告だけならPR の CI に置かないでください（${guide}）。`;
    if (Object.hasOwn(job, "continue-on-error")) problems.push(`${location} ${reason}`);
    array(job.steps ?? [], `${location} の steps`).forEach((rawStep, index) => {
      const where = `${location} の step ${index + 1}`;
      const step = record(rawStep, where);
      if (Object.hasOwn(step, "continue-on-error")) problems.push(`${where} ${reason}`);
      if (!checksPr || !Object.hasOwn(step, "run")) return;
      if (typeof step.run !== "string" || !prCommands.has(step.run.trim())) {
        problems.push(`${where} の run は mise run setup と mise run check:ci だけにしてください。` +
          `検査を足すときは mise.toml の check:ci の depends に足してください（${guide}）。`);
      }
    });
  }
  return problems;
}

function compare(
  required: ReturnType<typeof requiredContexts>, sources: ReturnType<typeof requiredSources>, sourceJobs: SourceJobs,
): string[] {
  const problems: string[] = [];
  const listedJobs = new Set<string>();
  for (const [name, { kind, source }] of sources) {
    if (!required.has(name)) problems.push(`${name}: ${registry} にありますが main の ruleset で必須ではありません。`);
    const diff = required.get(name);
    if (diff) problems.push(`${name}: main の ruleset で GitHub Actions の指定が必要です（${diff}）。` +
      "管理者が PR の head で mise run ruleset:apply -- --pr <番号> を実行し、差分を確認してから --yes を付けて反映してください。");
    listedJobs.add(source);
    const job = sourceJobs.get(source);
    if (!job) {
      const hint = kind === "commit_status_from" ? "workflow_run の出どころには statuses: write が必要です。" : "";
      problems.push(`${name}: ${source} が見つからないか、PR で動く job ではありません。${hint}`);
    } else if (kind === "job" && !job.checksPr) {
      problems.push(`${name}: ${source} は workflow_run でステータスを書くので、${registry} に commit_status_from で指定してください。`);
    } else if (kind === "job" && name !== job.name) {
      problems.push(`${name}: ${source} の表示名は ${job.name} です。一覧の名前と揃えてください。`);
    }
  }
  for (const name of required.keys()) {
    if (!sources.has(name)) problems.push(`${name}: main の ruleset で必須ですが ${registry} にありません。`);
  }
  for (const source of sourceJobs.keys()) {
    if (!listedJobs.has(source)) problems.push(`${source}: ${registry} に出どころとして載せるか、PR の CI に置かないでください（${guide}）。`);
  }
  return problems;
}

try {
  const sources = requiredSources();
  const required = requiredContexts(await branchRules(process.argv.slice(2)));
  const files = readdirSync(import.meta.dirname).filter((name) => /\.ya?ml$/.test(name)).sort();
  const sourceJobs: SourceJobs = new Map();
  const problems = files.flatMap((file) => inspectWorkflow(file, sourceJobs));
  problems.push(...compare(required, sources, sourceJobs));
  for (const line of problems) console.error(line);
  if (problems.length === 0) console.log(`workflow の照合: ${files.length} 件、違反 0 件`);
  process.exitCode = problems.length === 0 ? 0 : 1;
} catch (error) {
  console.error(`workflow を照合できません: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
