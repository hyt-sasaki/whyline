import { readFileSync } from "node:fs";

const { kinds, other }: { kinds: string[]; other: string } =
  JSON.parse(readFileSync(new URL("../config/review-kinds.json", import.meta.url), "utf8"));
const methods = ["構造", "型", "検査", "テスト", "文章"];
const noAction = "仕組みにしない";
const marker = "- 要修正:";

export const guidance = [
  `レビューの修正要求は行頭の「${marker}」で始め、直下に次の欄を1行ずつ続けてください。`,
  `「検査の担当：」で始まる返信にも同じ欄が必要です。複数の指摘に返信するときは「${marker}」で分けてください。`,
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

function findings(body: string, reply: boolean): Finding[] {
  // コメントの改行を残し、診断は元の本文の行番号で示す。
  const lines = body.replace(/<!--[^]*?(?:-->|$)/g, comment => comment.replace(/[^\n]/g, "")).split(/\r?\n/);
  const single: Finding = { line: 1, source: sourceOf(lines[0]), fields: new Map() };
  if (reply) lines[0] = lines[0].slice("検査の担当：".length);
  const items: Finding[] = [];
  let current: Finding | undefined = reply ? single : undefined;
  let fence: string | undefined;

  for (const [index, raw] of lines.entries()) {
    const delimiter = /^ {0,3}(\x60{3,}|~{3,})/.exec(raw)?.[1];
    if (fence) {
      if (delimiter?.startsWith(fence) && delimiter === raw.trim()) fence = undefined;
      continue;
    }
    fence = delimiter;
    if (index > 0 && raw.startsWith(marker)) {
      current = { line: index + 1, source: sourceOf(raw) ?? single.source, fields: new Map() };
      items.push(current);
      continue;
    }
    if (!current) continue;
    const field = /^ {0,3}(?:[-*+]\s+)?(種類|防ぎ方|見逃した理由|採らない)\s*[:：]\s*(.*)$/.exec(raw.replaceAll("**", ""));
    if (field) {
      current.fields.set(field[1], current.fields.has(field[1]) ? "" : field[2].trim());
    } else if (current === single && !current.fields.size) {
      if (!fence && !/^(?:\s*>|    |\t)/.test(raw)) single.source ??= sourceOf(raw);
    } else {
      // 欄以外の行が来たら、その先の欄をこの項目には使わない。
      current = undefined;
    }
  }
  return reply && !items.length ? [single] : items;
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
