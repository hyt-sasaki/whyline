import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { graphql } from "./github/api.ts";
import { idFormat } from "./id-format.ts";

const bodyQuery = `query($number: Int!) {
  repository(owner: "hyt-sasaki", name: "whyline") {
    issueOrPullRequest(number: $number) {
      __typename
      ... on Issue { body }
      ... on PullRequest { body baseRefOid headRefOid }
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
  const result = graphql(query, variables, 3000);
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

type Pull = { __typename: "PullRequest"; body: string; baseRefOid: string; headRefOid: string };
type Item = { __typename: "Issue"; body: string } | Pull;
const sha = /^[0-9a-f]{40}$/;
const kindNames = new Map([["product", "製品"], ["spec", "仕様"], ["development", "開発"]]);

function changeKinds({ baseRefOid: base, headRefOid: head }: Pull): unknown {
  if (!sha.test(base)) throw new Error("PR の比較元を取得できません。");
  const git = (...args: string[]) => execFileSync("git", args, {
    encoding: "utf8", stdio: "pipe", timeout: 15_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  }).trim();
  const main = git("show-ref", "--verify", "--hash", "refs/remotes/origin/main");
  try {
    git("merge-base", base, head);
  } catch {
    git("fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "origin", base, head);
  }

  // Like review-route, run the trusted main CLI. Only the disposable clone's HEAD points at the PR.
  const cwd = mkdtempSync(join(tmpdir(), "whyline-body-"));
  try {
    // Keep the caller's Git directory, credentials and config out of the clone.
    const run = (program: string, ...args: string[]) => execFileSync(program, args, {
      cwd, encoding: "utf8", stdio: "pipe", timeout: 60_000, maxBuffer: 16 * 1024 * 1024,
      env: { PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_NO_LAZY_FETCH: "1",
        GIT_ALLOW_PROTOCOL: "file", CUE_REGISTRY: "none", NODE_OPTIONS: "--preserve-symlinks" },
    });
    run("git", "clone", "--shared", "--no-checkout", "--template=", "--", process.cwd(), ".");
    run("git", "restore", "--source=" + main, "--worktree", "--", "src", "ledger/schema.cue", "package.json");
    run("git", "update-ref", "--no-deref", "HEAD", head);
    symlinkSync(join(import.meta.dirname, "../node_modules"), join(cwd, "node_modules"), "junction");
    return JSON.parse(run(process.execPath, "src/main.ts", "route", "--base", base)).kinds;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

async function hasDecision(body: string): Promise<boolean> {
  const { marked } = await import("marked");
  const tokens = marked.lexer(body);
  const heading = tokens.findIndex(t => t.type === "heading" && t.depth === 2 && t.text === "本機能への取り込み");
  if (heading < 0) return false;
  const first = tokens.slice(heading + 1).find(t =>
    t.type !== "space" && !(t.type === "html" && t.raw.trimStart().startsWith("<!--")));
  return first?.type === "paragraph" && /^(取り込む|取り込まない|保留)/.test(first.text.trimStart());
}

export async function pullMessages(body: string, kinds: unknown) {
  if (!Array.isArray(kinds) || !kinds.every(kind => kindNames.has(kind))) throw new Error("種類が分かりません。");
  const summary = `変更の種類: ${kinds.map(kind => kindNames.get(kind)).join("・") || "なし"}`;
  if (kinds.length !== 1 || kinds[0] !== "development" || await hasDecision(body)) return { summary };
  const warning = "警告: 開発だけの PR です。本文の「## 本機能への取り込み」に次のどれかを 1 行で書いてください。\n" +
    "  取り込む：REQ の案を書いた Issue の番号（マイルストーン M1〜M6）\n" +
    "  取り込まない：理由\n" +
    "  保留：「取り込み候補」ラベルの付いた Issue の番号";
  return { summary, warning };
}

async function check([number, ...extra]: string[]): Promise<void> {
  if (!/^[1-9][0-9]*$/.test(number) || extra.length) {
    console.error("使い方: mise run body:check <PR か Issue の番号>");
    return;
  }
  const { issueOrPullRequest: item } = query<{ issueOrPullRequest: Item }>(bodyQuery, { number: Number(number) });
  const ref = item.__typename === "Issue" ? "refs/heads/main" : item.headRefOid;
  if (item.__typename === "PullRequest") {
    if (!sha.test(ref)) throw new Error("PR の head を取得できません。");
    try {
      const { summary, warning } = await pullMessages(item.body, changeKinds(item));
      console.log(summary);
      if (warning) console.warn(warning);
    } catch {
      console.warn("変更の種類を確認できませんでした。git fetch origin main で手元を更新し、PR の両コミットと whyline route の出力を確認してください。");
    }
  }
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
