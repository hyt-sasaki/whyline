import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MarkedToken } from "marked";
import { offlineCue } from "../../modules/external/cue.ts";
import { changedFiles, gitOutput, localGit, mergeBase, noGitPrompt } from "../../modules/external/git.ts";
import { graphql, isReplyUrl } from "../../modules/github/api.ts";
import { sha } from "../../modules/github/responses.ts";
import { idFormat } from "./id-format.ts";
import { digestProblems } from "../../modules/issue-pr/public.ts";
import { changedChecks, savingsLabel, savingsThreshold, separateJobLabel, timeLabel } from "./tests-time.ts";

const bodyQuery = `query($number: Int!) {
  repository(owner: "hyt-sasaki", name: "whyline") {
    issueOrPullRequest(number: $number) {
      __typename
      ... on Issue { title body }
      ... on PullRequest { title body baseRefOid headRefOid }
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
  return result.data.repository as T;
}

export async function bodyIds(body: string): Promise<Set<string>> {
  const { marked } = await import("marked");
  const { pattern } = idFormat();
  const ids = new Set<string>();
  // List items can have text tokens containing inline code. Visit only the leaves.
  void marked.walkTokens(marked.lexer(body), (leaf) => {
    const token = leaf as MarkedToken;
    if (token.type !== "text" || token.tokens) return;
    for (const id of token.text.match(pattern) ?? []) ids.add(id);
  });
  return ids;
}

type WordRule = { pattern: RegExp; advice: string; literal: boolean };
type WordMatch = { line: number; word: string; advice: string; literal: boolean };

// Read only local lists. A PR's title and body are data, never patterns.
export function readWordRules(directory = ".yomiyasu-words") {
  const rules: WordRule[] = [];
  const warnings: string[] = [];
  for (const name of ["flag.txt", "flag-patterns.txt"]) {
    const file = join(directory, name);
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      warnings.push(`${file} を読み取れません。ファイルを確認してください。`);
      continue;
    }
    const literal = name === "flag.txt";
    for (const [i, line] of source.split(/\r\n?|\n/).entries()) {
      if (!line.trim() || line.trimStart().startsWith("#")) continue;
      const [left, right, extra] = line.split("\t");
      if (!left.trim() || !right?.trim() || extra !== undefined) {
        warnings.push(`${file}:${i + 1}: 2 つの項目をタブ 1 つで区切ってください。`);
        continue;
      }
      try {
        const pattern = new RegExp(literal ? RegExp.escape(left) : right, "gu");
        rules.push({ pattern, advice: literal ? right : left, literal });
      } catch {
        warnings.push(`${file}:${i + 1}: 正規表現を確認してください。`);
      }
    }
  }
  return { rules, warnings };
}

function withoutUrls(text: string): string {
  // A bare URL can contain nested parentheses. A closing delimiter outside it starts prose again.
  const url = /https?:\/\/|ftp:\/\/|www\./giu;
  let prose = "";
  let start = 0;
  for (let match; (match = url.exec(text));) {
    prose += text.slice(start, match.index) + " ";
    let depth = 0;
    for (start = url.lastIndex; start < text.length; start++) {
      const ch = text[start];
      if (/[\s<>「」、。（）]/u.test(ch)) break;
      if (ch === "(") depth++;
      if (ch === ")" && --depth < 0) break;
    }
    url.lastIndex = start;
  }
  return prose + text.slice(start);
}

export async function wordMatches(markdown: string, rules: readonly WordRule[]): Promise<WordMatch[]> {
  const { marked } = await import("marked");
  // Match on the original lines so $ never sees a Markdown token boundary.
  // Like skill-commands, tag occurrences before parsing: marked has no source positions.
  const candidates: WordMatch[] = [];
  // Use a private-use character: control characters invalidate Markdown link destinations.
  const source = markdown.replaceAll("\uE000", "\uFFFD").split(/\r\n?|\n/).map((line, i) => {
    const tags: { end: number; id: number }[] = [];
    for (const { pattern, advice, literal } of rules) {
      for (const match of line.matchAll(pattern)) {
        // A pattern may consume a leading separator (e.g. 「、写し」).
        const word = literal ? match[0] : match[0].replace(/^[^\p{L}\p{N}](?=\p{L})/u, "");
        if (!word) continue;
        tags.push({ end: match.index + match[0].length, id: candidates.length });
        candidates.push({ line: i + 1, word, advice, literal });
      }
    }
    let tagged = "";
    let start = 0;
    for (const { end, id } of tags.sort((a, b) => a.end - b.end)) {
      tagged += line.slice(start, end) + `\uE000${id}\uE000`;
      start = end;
    }
    return tagged + line.slice(start);
  }).join("\n");

  if (!candidates.length) return [];
  const hits: WordMatch[] = [];
  const quotes: number[] = [];
  const lexer = new marked.Lexer();
  // Reference names must still resolve even when their occurrences have different tags.
  if (source.includes("][")) {
    const links = marked.lexer(markdown).links;
    for (const [, name] of source.matchAll(/\]\[([^[\]]+)\]/gu)) {
      const key = name.trim().replace(/\s+/gu, " ").toLowerCase();
      const link = links[key.replace(/\uE000\d+\uE000/gu, "")];
      if (link) lexer.tokens.links[key] = link;
    }
  }
  void marked.walkTokens(lexer.lex(source), token => {
    // The whole label of an angle-bracket autolink is the URL, including Japanese punctuation.
    if (token.type === "link" && token.autolink && token.raw.startsWith("<")) token.tokens = [];
    // Inline HTML code and preformatted text are marked as escaped.
    if (token.type !== "text" || token.tokens || token.escaped) return;
    // The decoded text could contain a tag supplied as HTML character references.
    for (const [part, id] of withoutUrls(token.raw).matchAll(/「|」|\uE000(\d+)\uE000/gu)) {
      if (id) hits.push(candidates[Number(id)]);
      if (part === "「") quotes.push(hits.length);
      if (part === "」") hits.length = quotes.pop() ?? hits.length;
    }
  });
  return hits;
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

type Pull = { __typename: "PullRequest"; title: string; body: string; baseRefOid: string; headRefOid: string };
type Item = { __typename: "Issue"; title: string; body: string } | Pull;
const kindNames = new Map([["product", "製品"], ["spec", "仕様"], ["development", "開発"]]);

const gitOptions = { stdio: "pipe", timeout: 15_000, env: { ...process.env, ...noGitPrompt } } as const;

function pullBase({ baseRefOid: base, headRefOid: head }: Pull) {
  if (!sha.test(base)) throw new Error("PR の比較元を取得できません。");
  try {
    return mergeBase(base, head, gitOptions);
  } catch {
    gitOutput(["fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "origin", base, head], gitOptions);
    return mergeBase(base, head, gitOptions);
  }
}

function changeKinds({ baseRefOid: base, headRefOid: head }: Pull): unknown {
  const main = gitOutput(["show-ref", "--verify", "--hash", "refs/remotes/origin/main"], gitOptions).trim();
  // Like review-route, run the trusted main CLI. Only the disposable clone's HEAD points at the PR.
  const cwd = mkdtempSync(join(tmpdir(), "whyline-body-"));
  try {
    // Keep the caller's Git directory, credentials and config out of the clone.
    const options = {
      cwd, encoding: "utf8", stdio: "pipe", timeout: 60_000, maxBuffer: 16 * 1024 * 1024,
      env: { PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd, ...localGit, ...offlineCue, NODE_OPTIONS: "--preserve-symlinks" },
    } as const;
    gitOutput(["clone", "--shared", "--no-checkout", "--template=", "--", process.cwd(), "."], options);
    gitOutput(["restore", "--source=" + main, "--worktree", "--", "src", "ledger/schema.cue", "package.json"], options);
    gitOutput(["update-ref", "--no-deref", "HEAD", head], options);
    symlinkSync(join(import.meta.dirname, "../../../node_modules"), join(cwd, "node_modules"), "junction");
    return (JSON.parse(execFileSync(process.execPath, ["src/main.ts", "route", "--base", base], options)) as { kinds: unknown }).kinds;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

async function hasDecision(body: string): Promise<boolean> {
  const { marked } = await import("marked");
  const tokens = marked.lexer(body) as MarkedToken[];
  const heading = tokens.findIndex(t => t.type === "heading" && t.depth === 2 && t.text === "本機能への取り込み");
  if (heading < 0) return false;
  const first = tokens.slice(heading + 1).find(t =>
    t.type !== "space" && !(t.type === "html" && t.raw.trimStart().startsWith("<!--")));
  return first?.type === "paragraph" && /^(取り込む|取り込まない|保留)/.test(first.text.trimStart());
}

export async function pullMessages(body: string, kinds: unknown) {
  if (!Array.isArray(kinds) || !kinds.every((kind: unknown): kind is string => typeof kind === "string" && kindNames.has(kind))) throw new Error("種類が分かりません。");
  const summary = `変更の種類: ${kinds.map(kind => kindNames.get(kind)).join("・") || "なし"}`;
  if (kinds.length !== 1 || kinds[0] !== "development" || await hasDecision(body)) return { summary };
  const warning = "警告: 開発だけの PR です。本文の「## 本機能への取り込み」に次のどれかを 1 行で書いてください。\n" +
    "  取り込む：REQ の案を書いた Issue の番号（マイルストーン M1〜M6。M1.5 も含む）\n" +
    "  取り込まない：理由\n" +
    "  保留：「取り込み候補」ラベルの付いた Issue の番号";
  return { summary, warning };
}

// Three times per check, in the order of the same runs. Each added check must finish before one other check in every run.
function finishesFirst(text: string, tasks: string[]): boolean {
  const rows = new Map([...text.matchAll(/([\w:-]+) (\d+(?:\.\d+)?)・(\d+(?:\.\d+)?)・(\d+(?:\.\d+)?) 秒/g)]
    .map(([, name, ...times]) => [name, times.map(Number)]));
  return [...rows].some(([name, longest]) => !tasks.includes(name) &&
    tasks.every(task => rows.get(task)?.every((seconds, i) => seconds < longest[i])));
}

/** tasks は、GitHub で新しく動くか、コマンドが変わった検査の名前。 */
export async function timeWarning(body: string, date: Date, tasks: string[] = []): Promise<string | undefined> {
  const { marked } = await import("marked");
  // Ignore examples in code blocks and quotes, and remove comments before looking for either label.
  const line = marked.lexer(body).flatMap(t => {
    if (t.type !== "paragraph" || !t.tokens) return [];
    return t.tokens.map(part => part.type === "html" || part.type === "del" ? " " : part.raw).join("").split("\n");
  }).map(text => text.trimStart()).find(text => text.startsWith(timeLabel));
  const total = line?.slice(timeLabel.length).match(/^\s*(?:見積もり\s*)?([+-]?\d+(?:\.\d+)?)\s*CPU\s*秒/);
  const missing = tasks.filter(task => !line?.includes(task + " "));
  if (!line || !total || missing.length) {
    return `警告: ${missing.length ? `GitHub で動く検査が増えるか変わります（${missing.join("、")}）` : "対象のテストが変わります"}。PR 本文に mise run tests:time の最後の「${timeLabel}」の 1 行を貼り、見積もりなら秒数と起動回数を記入してください。`;
  }
  if (Number(total[1]) < savingsThreshold) return;

  // Count only evidence in this field. The reviewer checks the amount used and who replied.
  const tokens = marked.Lexer.lexInline(line.split(savingsLabel)[1] ?? "") as MarkedToken[];
  if (tokens.some(t => t.type === "link" && isReplyUrl(t.href))) return;
  const savings = tokens.map(t => t.type === "text" || t.type === "codespan" || t.type === "strong" ? t.text : " ").join("");
  for (const [, used] of savings.matchAll(/#[1-9]\d*（(\d+(?:\.\d+)?)）/g)) {
    if (Number(used) > 0) return;
  }
  // A separate job hides only the added checks. Tests that grew still need savings.
  const [results, jobs = ""] = line.split(separateJobLabel);
  const added = tasks.reduce((sum, task) => sum + Number(results.split(task + " ")[1]?.match(/^[+-]?\d+(?:\.\d+)?/)?.[0] ?? 0), 0);
  if (tasks.length && Number(total[1]) - added < savingsThreshold && finishesFirst(jobs, tasks)) return;
  const exception = date < new Date("2027-01-10T00:00:00+09:00");
  if (exception && savings.includes("#400（記録）")) return;
  return `警告: ${savingsThreshold} CPU 秒以上増えます。「${timeLabel}」の行の「${savingsLabel}」に、` +
    "短くした PR を #番号（使う分）の形で書くか、管理者の返事へのリンクを貼ってください。" +
    (tasks.length ? `足した検査が別のジョブで先に終わるなら、代わりに「${separateJobLabel}」に、足した検査といちばん長い検査の 3 回の秒数を「${tasks[0]} 80・82・79 秒」の形で書けます。` : "") +
    (exception ? "2027-01-09（日本時間）までにマージする例外は #400（記録）と書けます。" : "");
}

const templatePath = ".github/pull_request_template.md";

/** テンプレートにない、足りない、2 回ある、順が違う見出しと、その直し方。 */
export async function headingProblems(body: string, template: string): Promise<string[]> {
  const { marked } = await import("marked");
  // Headings in comments, code blocks and quotes are not top-level tokens.
  const read = (text: string) => (marked.lexer(text) as MarkedToken[]).flatMap((t, i, all) => {
    if (t.type !== "heading" || t.depth !== 2) return [];
    const note = all.slice(i + 1).find(next => next.type !== "space");
    return [{ name: t.text, optional: note?.type === "html" && /この節を消|ときだけ残す/.test(note.raw) }];
  });
  const known = read(template);
  if (!known.length) throw new Error(`${templatePath} に見出しがありません。`);
  const names = read(body).map(({ name }) => name);
  const order = known.map(({ name }) => name).filter(name => names.includes(name));
  const written = [...new Set(names)];
  const problems = written.filter(name => !order.includes(name)).map(name =>
    `「## ${name}」はテンプレートにない見出しです。中身を近い節に移してください（作業の記録、測り方、commit の番号は「見てほしい所」）。小見出しにするなら「###」にします。`);
  for (const { name, optional } of known) {
    if (!optional && !names.includes(name)) problems.push(`「## ${name}」がありません。テンプレートと同じ位置に足してください。`);
  }
  for (const name of order) {
    if (names.indexOf(name) !== names.lastIndexOf(name)) problems.push(`「## ${name}」が 2 回以上あります。1 つにまとめてください。`);
  }
  if (written.filter(name => order.includes(name)).join("\n") !== order.join("\n")) {
    problems.push(`見出しの順がテンプレートと違います。${order.map(name => `「${name}」`).join("、")}の順に並べてください。`);
  }
  return problems;
}

async function check([number, ...extra]: string[]): Promise<void> {
  if (!/^[1-9][0-9]*$/.test(number) || extra.length) {
    console.error("使い方: mise run body:check <PR か Issue の番号>");
    return;
  }
  const { issueOrPullRequest: item } = query<{ issueOrPullRequest: Item }>(bodyQuery, { number: Number(number) });
  const ref = item.__typename === "Issue" ? "refs/heads/main" : item.headRefOid;
  let base: string | undefined;
  if (item.__typename === "PullRequest") {
    if (!sha.test(ref)) throw new Error("PR の head を取得できません。");
    try {
      base = pullBase(item);
      const { summary, warning } = await pullMessages(item.body, changeKinds(item));
      console.log(summary);
      if (warning) console.warn(warning);
    } catch {
      console.warn("変更の種類を確認できませんでした。git fetch origin main で手元を更新し、PR の両コミットと whyline route の出力を確認してください。");
    }
    try {
      const changes = base ? changedChecks(process.cwd(), base, ref) : [];
      const warning = changes.length && await timeWarning(item.body, new Date(), changes.filter(c => c.task && c.after).map(c => c.path));
      if (warning) console.warn(warning);
    } catch (error) {
      console.warn(`検査の時間を確認できませんでした。${error instanceof Error ? error.message + "\n" : ""}`
        + "PR の両コミットを取得し、mise run tests:time で対象のテストを確認してください。");
    }
  }
  if (item.__typename === "PullRequest") {
    try {
      const template = gitOutput(["show", `refs/remotes/origin/main:${templatePath}`], gitOptions);
      for (const problem of await headingProblems(item.body, template)) console.warn(`警告: ${problem}`);
    } catch {
      console.warn(`本文の見出しを確認できませんでした。git fetch origin main で手元を更新し、${templatePath} を確認してください。`);
    }
  }
  // 文書だけの PR では「要点」を求めない。番号の突き合わせは、explainer を載せるときに行う。
  if (base && [...changedFiles({}, base, ref).keys()].some(path => !path.endsWith(".md"))) {
    for (const problem of digestProblems(item.body)) console.warn(`警告: ${problem}`);
  }
  const { rules, warnings } = readWordRules();
  for (const warning of warnings) console.warn(`警告: ${warning}`);
  for (const [field, text] of [["タイトル", item.title], ["本文", item.body]]) {
    for (const { line, word, advice, literal } of await wordMatches(text, rules)) {
      const message = literal ? `「${word}」 → 「${advice}」` : advice.startsWith(word) ? advice : `「${word}」: ${advice}`;
      console.warn(`警告: ${field} ${line} 行目: ${message}`);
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
