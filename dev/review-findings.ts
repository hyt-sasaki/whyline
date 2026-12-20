import { readFileSync } from "node:fs";

const { kinds, other }: { kinds: string[]; other: string } =
  JSON.parse(readFileSync(new URL("../config/review-kinds.json", import.meta.url), "utf8"));
const methods = ["構造", "型", "検査", "テスト", "文章"];
const noAction = "仕組みにしない";

export const guidance = [
  "「直してほしいこと」の各項目と「検査の担当：」で始まる返信には、指摘ごとに次の欄を1行ずつ書いてください。",
  `種類: ${kinds.join("／")}／${other}（説明） のいずれか`,
  `防ぎ方: ${methods.join("／")}／${noAction}（理由） のいずれかと Issue 番号（例: 検査 #142）`,
  "管理者の指摘には「見逃した理由: 理由」も必要です。自動レビューなどの指摘を採らないときは「採らない: 理由」だけで構いません。",
].join("\n");

type Source = "manager" | "agent";
type Finding = { line: number; source?: Source; fields: Map<string, string> };

function sourceOf(text: string): Source | undefined {
  const source = /管理者|自動レビュー|エージェント|実装の担当/.exec(text)?.[0];
  if (source) return source === "管理者" ? "manager" : "agent";
}

function requested(text: string): boolean {
  const title = text.replace(/\s/g, "");
  return /直してほしい|要修正/.test(title) &&
    !/直してほしい(?:点|こと|所|箇所)?[はが:：（(]?(?:特に)?(?:ありません|ない|なし|[0０]件)/.test(title);
}

const optional = /(?:^|[（(【])(?:任意(?:[・:：）)】]|$)|止めない|次の\s*Issue\s*の候補)|直さなくてよい|は任意(?:。|$)/;

// 「直してほしいこと」節の箇条と単独の「要修正」を拾う。引用や記入例は欄に数えない。
function findings(body: string, reply: boolean): Finding[] {
  const lines = body.replace(/<!--[^]*?(?:-->|$)/g, comment => comment.replace(/[^\n]/g, "")).split(/\r?\n/);
  const first = lines[0];
  lines[0] = reply ? first.slice("検査の担当：".length) : "";
  const result: Finding[] = [];
  let source = sourceOf(first);
  let active = reply || requested(first);
  let fallback = active ? 1 : 0;
  let prose = false;
  let level = 0;
  let indent: number | undefined;
  let current: Finding | undefined;
  let fence: string | undefined;
  function start(line: number, title: string) {
    fallback = 0;
    current = { line, source: sourceOf(title) ?? source, fields: new Map() };
    result.push(current);
  }

  for (const [index, raw] of lines.entries()) {
    const text = raw.trim().replaceAll("**", "");
    const marker = /^(\x60{3,}|~{3,})/.exec(text)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && marker === text) fence = undefined;
      continue;
    }
    if (marker) fence = marker;
    if (marker || !text || text.startsWith(">")) continue;
    const line = index + 1;
    const field = /^(?:[-*+]\s+)?(種類|防ぎ方|見逃した理由|採らない)\s*[:：]\s*(.*)$/.exec(text);
    if (field) {
      if (active && fallback) start(fallback, "");
      if (current) current.fields.set(field[1], current.fields.has(field[1]) ? "" : field[2]);
      continue;
    }

    const heading = /^(#{1,6})\s+(.+)/.exec(text);
    const title = heading?.[2] ?? text;
    const item = title.replace(/^(?:\d+[.)、]|[-*+])\s+/, "");
    const list = item !== title;
    const depth = raw.length - raw.trimStart().length;
    if (list && indent !== undefined && depth > indent) continue;
    const request = !reply && requested(title);
    const none = !reply && (list || fallback > 0) && /^(?:特に)?(?:なし|ありません|[0０]件)[。.]?$/.test(item);
    const section = heading && (!active || heading[1].length <= level || request);
    if (!reply && !list && (section || /^(?:直してほしい|要修正|任意|提案|次の\s*Issue)/.test(title))) {
      // 1 行目の予告と、小見出しをまとめるだけの親の見出しは指摘に数えない。
      if (fallback > 1) {
        if (prose || (heading ? heading[1].length <= level : !level)) start(fallback, "");
        else fallback = 0;
      }
      active = request && !optional.test(title);
      if (active) fallback = line;
      prose = false;
      level = heading?.[1].length ?? 0;
      indent = undefined;
      current = undefined;
    } else if (list || heading || request || none) {
      indent = depth;
      current = undefined;
      if (active || request) {
        fallback = 0;
        if (reply || (!none && !optional.test(item))) start(line, item);
      }
    } else if (reply && !current) {
      source ??= sourceOf(text);
    } else if (active) {
      prose = true;
    }
  }
  if (fallback) start(fallback, "");
  return result;
}

function explained(text: string, label: string): boolean {
  if (!text.startsWith(label)) return false;
  const note = text.slice(label.length).trim();
  const enclosed = (note.startsWith("（") && note.endsWith("）")) || (note.startsWith("(") && note.endsWith(")"));
  return enclosed && !!note.slice(1, -1).trim();
}

function prevention(text: string): boolean {
  const issue = /#[1-9]\d*\b/;
  if (!issue.test(text)) return false;
  const method = text.replace(issue, "").trim();
  return methods.some((name) => method.startsWith(name) && /^(?:$|[\s:：（(])/.test(method.slice(name.length)))
    || explained(method, noAction);
}

export function checkFindings(body: string, parent?: Source): string[] {
  const first = body.split(/\r?\n/, 1)[0];
  const reply = first.startsWith("検査の担当：");
  if (!reply && !first.startsWith("検査の担当のレビュー")) return [];

  const errors: string[] = [];
  for (const { line, source, fields } of findings(body, reply)) {
    // 行への返信では、本文に書かれた相手より GitHub 上の返信先を優先する。
    const origin = reply ? parent ?? source : undefined;
    if (origin === "agent" && fields.get("採らない")) continue;
    const kind = fields.get("種類") ?? "";
    const invalid = [];
    if (!kinds.includes(kind) && !explained(kind, other)) invalid.push("種類");
    if (!prevention(fields.get("防ぎ方") ?? "")) invalid.push("防ぎ方");
    if (origin === "manager" && !fields.get("見逃した理由")) invalid.push("見逃した理由");
    if (invalid.length) errors.push(`${line} 行目の指摘: ${invalid.join("・")}を確認してください。`);
  }
  return errors;
}
