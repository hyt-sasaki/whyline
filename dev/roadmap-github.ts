import { execFileSync } from "node:child_process";
import { repo } from "../.github/workflows/required-checks.ts";

export { repo };
export type Api = (method: "GET" | "PATCH" | "POST", path: string, body?: unknown) => unknown;

// gh に本文や GraphQL の変数を渡すときも、コマンド行には展開しない。
export const github: Api = (method, path, body) => {
  const endpoint = path === "graphql" ? path : `repos/${repo}${path ? "/" + path : ""}`;
  try {
    return JSON.parse(execFileSync("gh", [
      "api", "--hostname", "github.com", "--method", method, endpoint, ...(body ? ["--input", "-"] : []),
    ], {
      encoding: "utf8", input: body ? JSON.stringify(body) : undefined,
      stdio: ["pipe", "pipe", "pipe"], timeout: 20_000, maxBuffer: 32 * 1024 * 1024,
    }));
  } catch (error) {
    const denied = error instanceof Error && "stderr" in error && /\bHTTP 403\b/.test(String(error.stderr));
    throw new Error(`GitHub の ${method} ${path} に失敗しました${denied ? "（HTTP 403）" : ""}。対象と権限を確認し、再実行してください。`);
  }
};

export function* list<T>(api: Api, path: string): Generator<T> {
  for (let page = 1; ; page++) {
    const items = api("GET", `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    if (!Array.isArray(items)) throw new Error(`${path} の一覧を読み取れません。`);
    yield* items;
    if (items.length < 100) return;
  }
}
