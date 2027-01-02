import { ledgerErrors, type FieldError } from "../external/cue-errors.ts";
import type { Violation } from "./graph.ts";

export type CheckEntry = Violation & { verdict: "pending" | "violation" };

const MAX_VALUE = 80;
const shorten = (value: string) => [...value].length > MAX_VALUE ? [...value].slice(0, MAX_VALUE).join("") + "…" : value;

// 英数字と日本語の間だけを空ける。
const padded = (text: string) => text.replace(/^(?=[!-~])/, " ").replace(/(?<=[!-~])$/, " ");

function explain({ path, kind, values, allowed, notes, places }: FieldError, ofId: boolean): { message: string; fix: string } {
  const at = places.length ? `（${places.join("、")}）` : "";
  const shown = values.map(shorten).join(" と ");
  const choice = allowed.length ? `${path ? `${path} ` : "値"}は${padded(allowed.join(" か "))}にしてください。` : "";
  switch (kind) {
    case "unknown": return { message: `使えない項目 ${path}${at}。`, fix: `${path} を消すか、正しい名前に直してください。` };
    case "missing": return { message: `足りない項目 ${path}${at}。`, fix: `${path} を足してください。${choice}` };
    case "conflict": return { message: `${path} の値が ${shown} で食い違う${at}。`, fix: `${path} の値を 1 つにしてください。` };
    case "value": {
      if (ofId && path === "id" && !places.length) {
        return { message: `書式に合わない ID ${shown}。`, fix: "ID は、REQ- などの先頭のあとを、i、l、o、u を除く英小文字か数字の 4 文字にしてください。" };
      }
      const hint = notes.join("");
      // Outside nodes, a hint is about the path, not about the value written there.
      if (hint && !(ofId && shown)) return { message: hint + at, fix: hint };
      return { message: `${path && `${path} に`}使えない値 ${shown}${at}。${hint}`, fix: hint || choice };
    }
    case "other": return { message: `${path && `${path}: `}${notes.join(" ")}${at}`, fix: `${places[0] ?? "ledger/"} を、CUE の書き方と ledger/schema.cue に合うように直してください。` };
  }
}

/** 定義ファイルの誤りを、ID ごとに 1 件の違反にまとめる（SPEC-3qxr）。 */
export function ledgerViolations(diagnostic: string): CheckEntry[] {
  return ledgerErrors(diagnostic).map(({ section, id, fields }) => {
    const parts = fields.map((field) => explain(field, id !== undefined));
    const message = parts.map((part) => part.message).join("");
    return {
      rule: "REQ-gcs4",
      verdict: "violation",
      id: id ?? "ledger",
      message: id === undefined && section ? `${section}: ${message}` : message,
      fix: [...new Set(parts.map(({ fix }) => fix))].join(""),
    };
  });
}

export function reportChecks(entries: CheckEntry[], rules: number): number {
  let violations = 0;
  const key = ({ rule, verdict, id, message, fix }: CheckEntry) => JSON.stringify([rule, id, message, fix, verdict]);
  const ordered = entries.map((entry) => [key(entry), entry] as const)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  for (const [, { rule, verdict, id, message, fix }] of ordered) {
    console.log(JSON.stringify({ rule, verdict, id, message, fix }));
    if (verdict === "violation") violations++;
  }
  console.log(JSON.stringify({ rules, violations }));
  return violations ? 1 : 0;
}
