import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { array, readYaml, record, registry, repo as defaultRepo, requiredSources } from "./required-checks.ts";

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
  return ["pull_request", "pull_request_target", "pull_request_review"].some((event) => events.includes(event));
}

function inspectWorkflow(file: string, prJobs: Map<string, string>): string[] {
  const workflow = readYaml(join(import.meta.dirname, file), file);
  const checksPr = prWorkflow(workflow.on);
  const problems: string[] = [];
  const jobs = record(workflow.jobs, file + " の jobs");
  for (const [id, value] of Object.entries(jobs)) {
    const job = record(value, `${file} の job ${id}`);
    const name = job.name ?? id;
    if (typeof name !== "string") throw new Error(`${file} の job ${id} の name が文字列ではありません`);
    const location = `${file}: job \`${name}\``;
    if (checksPr) prJobs.set(`${file}/${id}`, name);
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

function compare(required: Set<string>, sources: ReturnType<typeof requiredSources>, prJobs: Map<string, string>): string[] {
  const problems: string[] = [];
  const listedJobs = new Set<string>();
  for (const [name, { kind, source }] of sources) {
    if (!required.has(name)) problems.push(`${name}: ${registry} にありますが main の ruleset で必須ではありません。`);
    listedJobs.add(source);
    const displayName = prJobs.get(source);
    if (displayName === undefined) {
      problems.push(`${name}: ${source} が見つからないか、PR で動く job ではありません。`);
    } else if (kind === "job" && name !== displayName) {
      problems.push(`${name}: ${source} の表示名は ${displayName} です。一覧の名前と揃えてください。`);
    }
  }
  for (const name of required) {
    if (!sources.has(name)) problems.push(`${name}: main の ruleset で必須ですが ${registry} にありません。`);
  }
  for (const source of prJobs.keys()) {
    if (!listedJobs.has(source)) problems.push(`${source}: ${registry} に出どころとして載せるか、PR の CI に置かないでください（${guide}）。`);
  }
  return problems;
}

try {
  const sources = requiredSources();
  const required = requiredContexts(await branchRules(process.argv.slice(2)));
  const files = readdirSync(import.meta.dirname).filter((name) => /\.ya?ml$/.test(name)).sort();
  const prJobs = new Map<string, string>();
  const problems = files.flatMap((file) => inspectWorkflow(file, prJobs));
  problems.push(...compare(required, sources, prJobs));
  for (const line of problems) console.error(line);
  if (problems.length === 0) console.log(`workflow の照合: ${files.length} 件、違反 0 件`);
  process.exitCode = problems.length === 0 ? 0 : 1;
} catch (error) {
  console.error(`workflow を照合できません: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
