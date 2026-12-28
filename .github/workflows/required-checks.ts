import { execFileSync } from "node:child_process";
import { join } from "node:path";

export const repo = "hyt-sasaki/whyline";
export const registry = ".github/required-checks.yml";
// All checks in the registry come from https://api.github.com/apps/github-actions.
export const githubActionsId = 15368;

export function integrationDiff(id: unknown): string | undefined {
  if (id === githubActionsId) return;
  const current = id === undefined || id === null ? "未指定" : JSON.stringify(id);
  return `integration_id: ${current} → ${githubActionsId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function record(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label} がオブジェクトではありません`);
  return value;
}

export function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} が一覧ではありません`);
  return value;
}

export function readYaml(path: string, label: string): Record<string, unknown> {
  const json = execFileSync("cue", ["export", "--out", "json", path], {
    encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "pipe"],
  });
  return record(JSON.parse(json), label);
}

export function requiredSources(path = join(import.meta.dirname, "..", "required-checks.yml")): Map<string, { kind: string; source: string }> {
  const entries = readYaml(path, registry);
  return new Map(Object.entries(entries).map(([name, value]) => {
    const [entry, ...rest] = Object.entries(record(value, `${registry}: ${name}`));
    const [kind, source] = entry ?? [];
    if (!name.trim() || rest.length || (kind !== "job" && kind !== "commit_status_from")
        || typeof source !== "string" || !/^[\w.-]+\.ya?ml\/[\w-]+$/.test(source)) {
      throw new Error(`${registry}: ${name} に job または commit_status_from を1つ、workflow/job の形で指定してください`);
    }
    return [name, { kind, source }];
  }));
}
