import { execFileSync } from "node:child_process";
import { idFormat } from "./id-format.ts";

const bodyQuery = `query($number: Int!) {
  repository(owner: "hyt-sasaki", name: "whyline") {
    issueOrPullRequest(number: $number) {
      __typename
      ... on Issue { body }
      ... on PullRequest { body headRefOid }
    }
  }
}`;

// One more read at the exact revision, including files introduced by the PR.
const definitionsQuery = `query($ledger: String!, $views: String!) {
  repository(owner: "hyt-sasaki", name: "whyline") {
    ledger: object(expression: $ledger) {
      ... on Tree { entries { name mode object { ... on Blob { text isTruncated } } } }
    }
    views: object(expression: $views) {
      ... on Tree { entries { name mode } }
    }
  }
}`;

function query<T>(query: string, variables: Record<string, string | number>): T {
  const result = JSON.parse(execFileSync("gh", ["api", "graphql", "--hostname", "github.com", "--input", "-"], {
    encoding: "utf8", input: JSON.stringify({ query, variables }), timeout: 3000, stdio: ["pipe", "pipe", "pipe"],
  }));
  if (result.errors?.length || !result.data?.repository) throw new Error("GitHub から取得できません。");
  return result.data.repository;
}

export async function bodyIds(body: string): Promise<Set<string>> {
  const { marked } = await import("marked");
  const { pattern } = idFormat();
  const ids = new Set<string>();
  // List items can have text tokens containing inline code. Visit only the leaves.
  void marked.walkTokens(marked.lexer(body), (token) => {
    if (token.type !== "text" || token.tokens) return;
    for (const id of token.text.match(pattern) ?? []) ids.add(id);
  });
  return ids;
}

type Entry = { name: string; mode: number };
type Definitions = {
  ledger: { entries: (Entry & { object: { text: string | null; isTruncated: boolean } })[] };
  views: { entries: Entry[] } | null;
};

function isFile(entry: Entry): boolean {
  return entry.mode === 0o100644 || entry.mode === 0o100755;
}

export function definedIds({ ledger, views }: Definitions): Set<string> {
  const ids = new Set<string>();
  for (const file of ledger.entries) {
    if (!isFile(file) || !file.name.endsWith(".cue")) continue;
    const { text, isTruncated } = file.object;
    if (typeof text !== "string" || isTruncated) throw new Error("定義ファイルの全文を取得できません。");
    // Read node keys as data. Do not evaluate CUE from the PR or count references as definitions.
    for (const [, id] of text.matchAll(/^[ \t]*nodes[ \t]*:[ \t]*"([^"\r\n]+)"[ \t]*:/gm)) ids.add(id);
  }
  if (!ids.size) throw new Error("ledger/ の定義を読み取れません。");
  for (const file of views?.entries ?? []) {
    const id = isFile(file) && /^(VIEW-[a-z0-9]+)\.[^.].*\.md$/.exec(file.name)?.[1];
    if (id) ids.add(id);
  }
  return ids;
}

type Item = { __typename: "Issue"; body: string } | { __typename: "PullRequest"; body: string; headRefOid: string };

async function check([number, ...extra]: string[]): Promise<void> {
  if (!/^[1-9][0-9]*$/.test(number) || extra.length) {
    console.error("使い方: mise run body:check <PR か Issue の番号>");
    return;
  }
  const { issueOrPullRequest: item } = query<{ issueOrPullRequest: Item }>(bodyQuery, { number: Number(number) });
  const ref = item.__typename === "Issue" ? "refs/heads/main" : item.headRefOid;
  if (item.__typename !== "Issue" && !/^[0-9a-f]{40}$/.test(ref)) throw new Error("PR の head を取得できません。");
  const ids = await bodyIds(item.body);
  if (!ids.size) return;
  const defined = definedIds(query<Definitions>(definitionsQuery, {
    ledger: `${ref}:ledger`, views: `${ref}:.apm/skills/design-viewpoints/viewpoints`,
  }));
  for (const id of ids) {
    if (!defined.has(id)) {
      console.warn(`警告: ${id} の定義がありません。打ち間違いは直し、例ならバッククォートで囲んでください（\`${id}\`）。`);
    }
  }
}

if (import.meta.main) {
  try {
    await check(process.argv.slice(2));
  } catch {
    console.warn("本文の ID を確認できませんでした。番号と gh の認証・通信、定義ファイルを確認してください。");
  }
}
