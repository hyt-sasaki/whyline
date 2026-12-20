import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const dayMs = 86_400_000;
type Track = "product" | "dev" | "drop";
type Command = [string, ...string[]];
export type Seed = {
  id: string; title: string; summary: string; firstSeen: string; lastSeen: string;
  candidate?: Track; origin?: "usage" | "idea"; privateRef?: string; publicRefs: string[]; targets: string[];
};
export type Issue = { number: number; title: string; body: string | null; state: "open" | "closed" };
export type Setting = {
  repository: string; read: Command; writeBack?: Command; privateHosts: string[]; expiresDays: number; devMilestone: string;
};

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("JSON のオブジェクトを指定してください。");
  return value as Record<string, unknown>;
}
function required(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) throw new Error(`${name} に空でない文字列を指定してください。`);
  return value;
}
function optional(value: unknown, name: string): string | undefined {
  return value === undefined ? undefined : required(value, name);
}
function list(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${name} を文字列の配列にしてください。`);
  return value.map((v: unknown) => required(v, name));
}
function date(value: unknown, name: string): string {
  const raw = required(value, name);
  const stamp = Date.parse(raw);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== raw) {
    throw new Error(`${name} を実在する日付（YYYY-MM-DD）にしてください。`);
  }
  return raw;
}
function webUrl(value: string): URL {
  const url = URL.parse(value);
  if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("publicRefs には認証情報を含まない HTTP または HTTPS の URL を指定してください。");
  }
  return url;
}
export function parseSeed(value: unknown): Seed {
  const s = record(value);
  const id = required(s.id, "id");
  const title = required(s.title, "title");
  if (/[\r\n]/u.test(id + title) || [...title].length > 256) throw new Error("id と title は一行、title は256文字以内にしてください。");
  const firstSeen = date(s.firstSeen, "firstSeen");
  const lastSeen = date(s.lastSeen, "lastSeen");
  if (firstSeen > lastSeen) throw new Error("lastSeen は firstSeen 以降の日付にしてください。");
  const candidate = s.candidate;
  if (candidate !== undefined && candidate !== "product" && candidate !== "dev" && candidate !== "drop") {
    throw new Error("candidate は product・dev・drop のいずれかにしてください。");
  }
  const origin = s.origin;
  if (origin !== undefined && origin !== "usage" && origin !== "idea") throw new Error("origin は usage または idea にしてください。");
  const publicRefs = list(s.publicRefs ?? [], "publicRefs");
  publicRefs.forEach(webUrl);
  return { id, title, summary: required(s.summary, "summary"), firstSeen, lastSeen, candidate, origin,
    privateRef: optional(s.privateRef, "privateRef"), publicRefs, targets: list(s.targets ?? [], "targets") };
}

export function jsonLines<T>(text: string, source: string, parse: (raw: unknown) => T): T[] {
  return text.split(/\r?\n/).flatMap((line, index) => {
    if (!line.trim()) return [];
    try { return [parse(JSON.parse(line))]; }
    catch (error) {
      const remedy = error instanceof SyntaxError ? "1行に1つの JSON を書いてください。" : message(error);
      throw new Error(`${source} の ${index + 1} 行目: ${remedy}`);
    }
  });
}

function command(value: unknown, name: string): Command {
  const [program, ...args] = list(value, name);
  return [required(program, name), ...args];
}
function hostName(value: string): string {
  const url = URL.parse("https://" + value);
  if (!url || /[\s/@:?#]/u.test(value) || url.hostname === "") throw new Error("privateHosts はスキームやパスのないホスト名で指定してください。");
  return url.hostname.replace(/\.$/, "");
}
function setting(value: unknown): Setting {
  const c = record(value);
  const repository = required(c.repository, "repository");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("repository は owner/repo の形にしてください。");
  const expiresDays = c.expiresDays ?? 14;
  if (typeof expiresDays !== "number" || !Number.isSafeInteger(expiresDays) || expiresDays < 1) throw new Error("expiresDays は正の整数にしてください。");
  if (c.privateHosts === undefined) throw new Error("privateHosts を指定してください。非公開ホストが無ければ空配列にできます。");
  return { repository, expiresDays, read: command(c.read, "read"),
    writeBack: c.writeBack === undefined ? undefined : command(c.writeBack, "writeBack"),
    devMilestone: required(c.devMilestone ?? "開発者体験", "devMilestone"), privateHosts: list(c.privateHosts, "privateHosts").map(hostName) };
}
function parseIssue(raw: unknown): Issue {
  const i = record(raw);
  if (typeof i.number !== "number" || !Number.isSafeInteger(i.number) || i.number <= 0
    || (i.state !== "open" && i.state !== "closed") || (i.body !== null && typeof i.body !== "string")) throw new Error("Issue 一覧の形が違います。");
  return { number: i.number, title: required(i.title, "Issue.title"), state: i.state, body: i.body };
}

// Use word boundaries in Japanese as well as Latin text; particles alone are not evidence of a duplicate.
const words = new Intl.Segmenter("ja", { granularity: "word" });
const generic = new Set(["する", "した", "ない", "ある", "ため", "もの", "こと", "なる", "おく", "issue", "pr"]);
function terms(text: string): Set<string> {
  return new Set([...words.segment(text.normalize("NFKC").toLowerCase())]
    .filter(word => word.isWordLike && [...word.segment].length >= 2 && !generic.has(word.segment))
    .map(word => word.segment));
}
function related(seed: Seed, issues: Issue[]) {
  const keys = terms(seed.title + " " + seed.summary);
  const named = [...terms(seed.title)].filter(key => /^[a-z][a-z0-9]+$/u.test(key));
  return issues.map(issue => {
    const topic = terms(issue.title + " " + (issue.body ?? ""));
    const intersection = [...keys].filter(key => topic.has(key)).length;
    return { issue, intersection, namedMatch: named.length === 0 || named.some(key => topic.has(key)),
      score: intersection / Math.max(1, Math.min(keys.size, topic.size)) };
  }).filter(x => x.namedMatch && x.intersection >= 2 && x.score >= 0.25)
    .sort((a, b) => b.score - a.score || b.intersection - a.intersection || a.issue.number - b.issue.number)
    .slice(0, 3).map(x => x.issue);
}

export function collect(seeds: Seed[], issues: Issue[], today: string, expiresDays: number) {
  const at = Date.parse(date(today, "today"));
  const byId = new Map<string, { seed: Seed; sightings: number }>();
  for (const seed of seeds) {
    if (Date.parse(seed.lastSeen) > at) throw new Error("lastSeen が仕分けの日付より未来です。アダプタの日付を確認してください。");
    const prev = byId.get(seed.id);
    if (!prev) byId.set(seed.id, { seed, sightings: 1 });
    else byId.set(seed.id, {
      seed: { ...(seed.lastSeen >= prev.seed.lastSeen ? seed : prev.seed),
        firstSeen: seed.firstSeen < prev.seed.firstSeen ? seed.firstSeen : prev.seed.firstSeen },
      sightings: prev.sightings + 1,
    });
  }
  return [...byId.values()].map(row => ({
    ...row, remaining: expiresDays - (at - Date.parse(row.seed.lastSeen)) / dayMs, related: related(row.seed, issues),
  })).sort((a, b) => Number(a.remaining <= 0) - Number(b.remaining <= 0)
    || Number(b.seed.origin === "usage") - Number(a.seed.origin === "usage")
    || b.seed.lastSeen.localeCompare(a.seed.lastSeen) || a.seed.id.localeCompare(b.seed.id));
}

export function render(rows: ReturnType<typeof collect>, milestones: string[], today: string, privateHosts: string[]): string {
  const inline = (text: string) => text.replace(/[\r\n]+/gu, " ").replace(/[<>]/g, c => c === "<" ? "&lt;" : "&gt;");
  const privateRefs = rows.map(({ seed }) => seed.privateRef);
  const header = `# 種の仕分け（${today}）\n\n開いているマイルストーン: ${milestones.map(inline).join("、") || "なし"}\n`;
  ensurePublic(header, privateHosts, privateRefs, rows.flatMap(({ seed }) => seed.publicRefs));
  const sections = rows.map(({ seed, sightings, remaining, related }) => {
    const section = [
      `## ${inline(seed.title)}`,
      `- ID: ${inline(seed.id)} / 分類候補: ${seed.candidate ?? "未指定"} / 出た回数: ${sightings} / ${remaining > 0 ? `残り ${remaining} 日` : "期限切れ"}`,
      `- ${inline(seed.summary)}`,
      `- 似た Issue: ${related.map(i => `#${i.number}（${i.state === "open" ? "未完了" : "終了"}）${inline(i.title)}`).join("、") || "なし"}`, "",
    ].join("\n");
    ensurePublic(section, privateHosts, privateRefs, seed.publicRefs);
    return section;
  });
  return [header, ...sections].join("\n");
}

type Decision = { id: string; action: "promote" | "drop" | "hold"; reason: string; viewpoint: string; track?: "product" | "dev" };
function decision(raw: unknown): Decision {
  const { id, action, reason, viewpoint, track } = record(raw);
  if (action !== "promote" && action !== "drop" && action !== "hold") throw new Error("action は promote・drop・hold のいずれかにしてください。");
  if ((action === "promote" && track !== "product" && track !== "dev") ||
    (action !== "promote" && track !== undefined)) throw new Error("promote の行だけ track に product または dev を指定してください。");
  return { id: required(id, "id"), action, reason: required(reason, "reason"), viewpoint: required(viewpoint, "viewpoint"),
    track: track === "product" || track === "dev" ? track : undefined };
}

// Keep balanced parentheses in a URL, but leave the closing Markdown delimiter out.
function* links(text: string, allowed: Set<string>) {
  for (const { index } of text.matchAll(/https?:(?=\S)/giu)) {
    const enclosed = text[index - 1] === "<" || text.slice(index - 2, index) === "](";
    let depth = 0, end = index;
    for (; end < text.length; end++) {
      const c = text[end];
      if (/[\s<>"`]/u.test(c) || (!enclosed && /[、！？「」『』（）]/u.test(c))) break;
      if (c === "(") depth++;
      if (c === ")") {
        if (!depth) break;
        depth--;
      }
    }
    const raw = text.slice(index, end);
    // Punctuation can belong to a listed path or query, especially in an explicit link.
    const url = URL.parse(raw);
    if (enclosed || (url && allowed.has(url.href))) yield url;
    else yield URL.parse(raw.replace(/[。.,;:!?'\]}]+$/u, ""));
  }
}

function ensurePublic(output: string, privateHosts: string[], privateRefs: (string | undefined)[], publicRefs: string[]): void {
  const text = output.replace(/&(?:#([0-9]{1,7})|#x([0-9a-f]{1,6})|(period|colon|sol|lt|gt|amp));/giu,
    (original: string, decimal?: string, hex?: string, named?: string) => {
      if (named) return ({ period: ".", colon: ":", sol: "/", lt: "<", gt: ">", amp: "&" })[named.toLowerCase()] ?? original;
      const value = Number.parseInt(decimal ?? hex ?? "", decimal ? 10 : 16);
      return value <= 0x10ffff ? String.fromCodePoint(value) : original;
    }).replace(/\\([.\/:])/gu, "$1");
  const content = text.normalize("NFKC").toLowerCase();
  // Block an exact private reference, and configured names even in Markdown destinations or bare links.
  const privateMention = privateHosts.some(host => {
    const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9-])${escaped}\\.?(?=$|[^a-z0-9.-])`, "u").test(content);
  });
  const blocked = "非公開の参照があります。種、仕分け結果、似た Issue、マイルストーンを確認してください。";
  if (privateMention || privateRefs.some(ref => ref && content.includes(ref.normalize("NFKC").toLowerCase()))) throw new Error(blocked);
  const allowed = new Set(publicRefs.map(ref => webUrl(ref).href));
  for (const url of links(text, allowed)) {
    const host = url?.hostname.replace(/\.$/, "");
    if (host && privateHosts.some(name => host === name || host.endsWith("." + name))) throw new Error(blocked);
    if (!url || !allowed.has(url.href)) throw new Error("publicRefs にない URL があります。公開できる URL だけを登録してください。");
    if (privateRefs.some(ref => ref && URL.parse(ref)?.href === url.href)) throw new Error(blocked);
  }
}

export function issueDraft(seed: Seed, choice: Decision, privateHosts: string[], devMilestone: string) {
  const title = seed.title;
  const body = [seed.summary, "", "## 仕分けの記録", "", `- 理由: ${choice.reason}`, `- 観点: ${choice.viewpoint}`,
    ...(choice.track === "dev" && seed.targets.length ? [`- 改善したい指標: ${seed.targets.join("、")}`] : []),
    ...(seed.publicRefs.length ? ["", "## 公開資料", ...seed.publicRefs.map(url => `- ${url}`)] : []),
  ].join("\n");
  ensurePublic([title, body, choice.track === "dev" ? devMilestone : ""].join("\n"), privateHosts, [seed.privateRef], seed.publicRefs);
  return { title, body, labels: ["from:seed", ...(choice.track === "product" ? ["kind:decision"] : [])],
    ...(choice.track === "dev" ? { milestone: devMilestone } : {}) };
}

function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function run([program, ...args]: Command, options: { input?: string; purpose: string; adapter?: boolean }): string {
  try { return execFileSync(program, args, {
    encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], input: options.input, timeout: 60_000, maxBuffer: 32 << 20,
    env: options.adapter ? { ...process.env, GH_TOKEN: undefined, GITHUB_TOKEN: undefined, GH_ENTERPRISE_TOKEN: undefined } : undefined,
  }); } catch {
    // The adapter, GitHub CLI, or buffer may echo private line data. Do not forward it.
    throw new Error(`${options.purpose}に失敗しました。コマンドとその実行権限を確認してください。`);
  }
}
function pages(repo: string, path: string): unknown[] {
  const text = run(["gh", "api", "--paginate", "--slurp", `repos/${repo}/${path}`], { purpose: "GitHub の読み取り" });
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value) || value.some(page => !Array.isArray(page))) throw new Error("GitHub の一覧が配列ではありません。");
  return value.flat();
}
function main(args: string[]): void {
  const [config, result, publish, ...rest] = args;
  if (!config || config.startsWith("--") || (publish !== undefined && publish !== "--publish") || rest.length || result === "--publish") {
    throw new Error("使い方: mise run ideas:triage -- <設定.json> [仕分け結果.jsonl [--publish]]");
  }
  const c = setting(JSON.parse(readFileSync(config, "utf8")));
  if (publish && (process.env.CI || process.env.GITHUB_ACTIONS)) throw new Error("Issue の公開は手元で確認してから行ってください。");
  const seeds = jsonLines(run(c.read, { purpose: "種の読み取り", adapter: true }), "アダプタの出力", parseSeed);
  const issues = pages(c.repository, "issues?state=all&per_page=100").filter(item => !record(item).pull_request).map(parseIssue);
  const milestones = pages(c.repository, "milestones?state=open&per_page=100").map(raw => required(record(raw).title, "milestone.title"));
  const today = new Date().toISOString().slice(0, 10);
  const rows = collect(seeds, issues, today, c.expiresDays);
  if (!result) {
    console.log(render(rows, milestones, today, c.privateHosts));
    return;
  }
  const choices = jsonLines(readFileSync(result, "utf8"), "仕分け結果", decision);
  const seen = new Set<string>();
  const drafts = choices.flatMap(choice => {
    if (seen.has(choice.id)) throw new Error("仕分け結果に同じ id が複数あります。一つにしてください。");
    seen.add(choice.id);
    const row = rows.find(r => r.seed.id === choice.id);
    if (!row) throw new Error("仕分け結果にアダプタが返していない id があります。");
    if (choice.action !== "promote") return [];
    if (row.remaining <= 0) throw new Error("期限切れの種は昇格できません。再度出てきたときに入力へ戻してください。");
    if (choice.track === "dev" && !milestones.includes(c.devMilestone)) throw new Error("開発用のマイルストーンが開いていません。設定を確認してください。");
    const draft = issueDraft(row.seed, choice, c.privateHosts, c.devMilestone);
    if (issues.some(i => i.title === draft.title && i.body?.trim() === draft.body.trim())) {
      // A previous run may have created the Issue before write-back failed.
      throw new Error("同じタイトルと本文の Issue がすでにあります。番号を確かめてアダプタに記録してください。");
    }
    return [{ id: row.seed.id, draft }];
  });
  if (!publish) { console.log(JSON.stringify(drafts.map(x => x.draft), null, 2)); return; }
  const titles = new Set<string>();
  for (const { draft } of drafts) {
    if (titles.has(draft.title)) throw new Error("同じタイトルを複数件公開しようとしています。仕分け結果を確認してください。");
    titles.add(draft.title);
  }
  for (const { id, draft } of drafts) {
    const command: Command = ["gh", "issue", "create", "--repo", c.repository, "--title", draft.title, "--body-file", "-",
      ...draft.labels.flatMap(label => ["--label", label]), ...(draft.milestone ? ["--milestone", draft.milestone] : [])];
    const url = run(command, { input: draft.body, purpose: "Issue の作成" }).trim();
    const created = URL.parse(url);
    const path = created?.pathname.split("/") ?? [];
    const number = path[4];
    if (created?.origin !== "https://github.com" || path.slice(1, 4).join("/") !== `${c.repository}/issues` || !/^[1-9]\d*$/.test(number ?? "")) {
      throw new Error("作成結果から Issue 番号を確認できません。再実行の前に GitHub を確認してください。");
    }
    console.log(`作成: ${url}`);
    if (c.writeBack) run(c.writeBack, { input: JSON.stringify({ id, issue: Number(number) }) + "\n", purpose: "種への書き戻し", adapter: true });
  }
}
if (import.meta.main) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(`種を仕分けできません: ${message(error)}`); process.exitCode = 1; }
}
