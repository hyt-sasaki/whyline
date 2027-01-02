import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { gitOutput } from "../../modules/external/git.ts";
import { repo, request } from "../../modules/github/api.ts";
import { idFormat } from "./id-format.ts";

const root = `repos/${repo}`;
const endpoint = `${root}/autolinks`;
const registry = ".github/autolinks.json";
type Link = { key_prefix: string; url_template: string; is_alphanumeric: boolean };
export type Api = (method: "GET" | "POST" | "DELETE", path: string, body?: Link) => unknown;

export function configuredLinks(config = JSON.parse(readFileSync(registry, "utf8")) as Record<string, unknown>): Link[] {
  const { prefixes } = idFormat();
  const missing = prefixes.filter((key) => !Object.hasOwn(config, key));
  const extra = Object.keys(config).filter((key) => !prefixes.includes(key));
  if (missing.length || extra.length) {
    throw new Error(`${registry} を ledger/schema.cue の #ID に合わせてください。` +
      `足す接頭辞（${missing.join("、") || "なし"}）、消す接頭辞（${extra.join("、") || "なし"}）。` +
      "修正後に管理者が mise run autolinks:apply で差分を確認してください。");
  }
  return prefixes.map((key_prefix) => {
    const url_template = config[key_prefix];
    if (typeof url_template !== "string" || !url_template.startsWith("https://") ||
        !URL.canParse(url_template) || !url_template.includes("<num>")) {
      throw new Error(`${registry} の ${key_prefix} に <num> を含む HTTPS の URL を指定してください。`);
    }
    return { key_prefix, url_template, is_alphanumeric: true };
  });
}

function currentLinks(api: Api) {
  const links = api("GET", endpoint);
  if (!Array.isArray(links)) throw new Error("自動リンクの一覧を取得できません。");
  const current = new Map<string, Link & { id: number }>();
  const ids = new Set<number>();
  for (const link of links as (Partial<Record<keyof Link | "id", unknown>> | null)[]) {
    const { id, key_prefix, url_template, is_alphanumeric } = link ?? {};
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || ids.has(id) ||
        typeof key_prefix !== "string" || !key_prefix || current.has(key_prefix) ||
        typeof url_template !== "string" || typeof is_alphanumeric !== "boolean") {
      throw new Error("GitHub の自動リンクに不正な値か重複があります。");
    }
    current.set(key_prefix, { id, key_prefix, url_template, is_alphanumeric });
    ids.add(id);
  }
  return current;
}

function describe(link: Link): string {
  return `${link.key_prefix} ${link.url_template}（${link.is_alphanumeric ? "英数字" : "数字"}）`;
}

export function applyAutolinks(
  desired: Link[], yes: boolean, api: Api, print: (line: string) => void, confirmSource: () => void,
): void {
  const current = currentLinks(api);
  const changed = desired.filter((link) => {
    const old = current.get(link.key_prefix);
    return !old || old.url_template !== link.url_template || old.is_alphanumeric !== link.is_alphanumeric;
  });
  const unmanaged = [...current.values()].filter((old) => !desired.some((link) => link.key_prefix === old.key_prefix));
  for (const old of unmanaged) print(`管理外（残す） ${describe(old)}`);
  if (!changed.length) {
    print("管理する自動リンクに差分はありません。");
    return;
  }
  for (const link of changed) {
    const old = current.get(link.key_prefix);
    if (old) print(`- ${describe(old)}`);
    print(`+ ${describe(link)}`);
  }
  if (!yes) {
    print("差分を表示しただけです。反映するには管理者が main で --yes を付けて実行してください。");
    return;
  }

  confirmSource();
  if (!isDeepStrictEqual(currentLinks(api), current)) {
    throw new Error("確認中に自動リンクが変わりました。差分を確認し直してください。");
  }
  // GitHub only supports creation and deletion. https://docs.github.com/en/rest/repos/autolinks
  for (const link of changed) {
    const old = current.get(link.key_prefix);
    if (old) api("DELETE", `${endpoint}/${old.id}`);
    api("POST", endpoint, link);
  }
  print("自動リンクを反映しました。");
}

const autolinksApi: Api = (method, path, body) => {
  const result = request(method, path, body);
  return method === "GET" ? JSON.parse(result) : undefined;
};

export function confirmMain(api: Api, git: (...args: string[]) => string): void {
  const remote = api("GET", `${root}/git/ref/heads/main`) as { object: { sha: string } };
  if (git("branch", "--show-current") !== "main" || git("rev-parse", "HEAD") !== remote.object.sha ||
      git("status", "--porcelain", "--", registry)) {
    throw new Error(`反映には GitHub と同じコミットの main と未編集の ${registry} が必要です。`);
  }
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 1 || args[0] !== "--yes")) {
      throw new Error("使い方: mise run autolinks:apply -- [--yes]");
    }
    if (process.env.CI) throw new Error("管理者の手元でだけ実行してください。");
    const git = (...args: string[]) => gitOutput(args, { timeout: 10_000 }).trim();
    applyAutolinks(configuredLinks(), args[0] === "--yes", autolinksApi, console.log, () => confirmMain(autolinksApi, git));
  } catch (error) {
    console.error(`自動リンクを反映できません: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
