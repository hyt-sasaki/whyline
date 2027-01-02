import { execFileSync, type ExecFileSyncOptions } from "node:child_process";
import { repo } from "../../../.github/workflows/required-checks.ts";

export { repo };
export const repositoryUrl = `https://api.github.com/repos/${repo}`;
type Method = "GET" | "PATCH" | "POST" | "PUT" | "DELETE";
export type Api = (method: Method, path: string, body?: unknown, timeout?: number) => unknown;

type Options = Pick<ExecFileSyncOptions, "stdio" | "maxBuffer"> & { timeout: number };

export function runGh(args: string[], options: Options & { input?: string }): string {
  return execFileSync("gh", args, { encoding: "utf8", ...options });
}

// 本文や GraphQL の変数をコマンド行に展開しない。空の応答を返す DELETE もある。
export function request(method: Method, endpoint: string, body?: unknown, options: Options = { timeout: 20_000 }): string {
  return runGh(["api", "--hostname", "github.com", "--method", method, endpoint,
    ...(body ? ["--input", "-"] : [])], { ...options, input: body ? JSON.stringify(body) : undefined });
}

export const github: Api = (method, path, body, timeout = 20_000) => {
  const endpoint = path === "graphql" ? path : `repos/${repo}${path ? "/" + path : ""}`;
  try {
    const result = request(method, endpoint, body, {
      stdio: ["pipe", "pipe", "pipe"], timeout, maxBuffer: 32 * 1024 * 1024,
    });
    // workflow_dispatch は API の版により 204（本文なし）または起動した実行を返す。
    const dispatch = method === "POST" && /^actions\/workflows\/[\w.-]+\/dispatches$/.test(path);
    return (method === "DELETE" || method === "PUT" || dispatch) && !result.trim() ? undefined : JSON.parse(result);
  } catch (error) {
    // stderr の全文は、公開のログに出るので出さない。
    const { code, stderr } = error as { code?: unknown; stderr?: unknown };
    const reason = code === "ETIMEDOUT" ? `${timeout / 1000} 秒で時間切れ` : /\bHTTP \d{3}\b/.exec(String(stderr))?.[0];
    throw new Error(`GitHub の ${method} ${endpoint} に失敗しました${reason ? `（${reason}）` : ""}。対象と権限を確認し、再実行してください。`);
  }
};

export function graphql(query: string, variables: Record<string, string | number>, timeout: number) {
  return JSON.parse(runGh(["api", "graphql", "--hostname", "github.com", "--input", "-"], {
    input: JSON.stringify({ query, variables }), timeout, stdio: ["pipe", "pipe", "pipe"],
  })) as { data?: { repository?: unknown } | null; errors?: unknown[] };
}

const replyUrl = new RegExp(`^https://github\\.com/${RegExp.escape(repo)}/(?:issues|pull)/\\d+(?:/files)?` +
  "#(?:issuecomment-|pullrequestreview-|discussion_r|r)\\d+[。、）」]*$");

export function isReplyUrl(url: string) {
  return replyUrl.test(url);
}

export function pullShas(endpoint: string): string[] {
  return runGh(["api", endpoint, "--jq", "[.base.sha, .head.sha] | @tsv"], { timeout: 30_000 }).trim().split("\t");
}

export function putArtifact(endpoint: string, type: string, snapshot: string, head: string): void {
  runGh(["api", "-X", "PUT", endpoint, "-f", `type=${type}`, "-F", `body=@${snapshot}`,
    "-f", `commit_oid=${head}`, "--jq", "[.name,.commit_oid]|@tsv"], { stdio: "inherit", timeout: 30_000 });
}

export function* list<T>(api: Api, path: string): Generator<T> {
  for (let page = 1; ; page++) {
    const items = api("GET", `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    if (!Array.isArray(items)) throw new Error(`${path} の一覧を読み取れません。`);
    yield* items;
    if (items.length < 100) return;
  }
}
