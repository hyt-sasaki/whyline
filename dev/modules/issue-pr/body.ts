import { repo } from "../../../.github/workflows/required-checks.ts";
import { validId } from "../../github/responses.ts";

// 本文をコマンドや URL として使わない。自リポジトリの番号だけを、該当する行の先頭から読む。
export function references(body: string | null, kind: "targets" | "closes" | "blocked" | "before") {
  const prefix = kind === "blocked" ? /^blocked\s+by\b:?\s*/i : /^(?:refs|close[sd]?|fix(?:es|ed)?|resolve[sd]?)\b:?\s*/i;
  let level = 0;
  const numbers = new Set<number>();
  let fence = "";
  for (const line of (body ?? "").replace(/<!--[^]*?(?:-->|$)/g, "").split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && marker === line.trim()) fence = "";
      continue;
    }
    if (marker) { fence = marker; continue; }
    if (kind === "targets") {
      const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
      if (heading) {
        if (heading[1].length <= level) level = 0;
        if (/^対象の[ \t]*Issue$/i.test(heading[2])) level = heading[1].length;
        continue;
      }
      if (!level) continue;
    }
    let rest = line.replace(/^ {0,3}(?:[-*+] )?/, "");
    if (kind === "before") {
      if (!/^先に入れる[ \t]+PR[ \t]*[：:]/.test(rest)) continue;
      // 理由を挟んで複数の番号が並ぶ。別のリポジトリの owner/repo#番号 は拾わない。
      for (const [, digits] of rest.matchAll(/(?<![\w./#-])#([1-9]\d*)(?!\w)/g)) {
        const id = Number(digits);
        if (validId(id)) numbers.add(id);
      }
      continue;
    }
    if (!prefix.test(rest)) continue;
    let closes = false;
    while (rest) {
      const word = prefix.exec(rest)?.[0];
      if (word) {
        closes = !/^refs/i.test(word);
        rest = rest.slice(word.length);
      }
      const match = /^(?:(?:([\w.-]+\/[\w.-]+)?#)|https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/)([1-9]\d*)(?=$|[\s,、。;()（）]|\.$)/i.exec(rest);
      if (!match) break;
      const owner = match[1] ?? match[2] ?? repo;
      const id = Number(match[3]);
      if (owner.toLowerCase() === repo && validId(id) && (kind !== "closes" || closes)) numbers.add(id);
      rest = rest.slice(match[0].length).replace(/^[\s,、;]+/, "");
    }
  }
  return [...numbers];
}

/**
 * 「判断してほしいこと」の節に書かれた答え。自動マージと公開ページの両方が使う。
 * complete は、節がちょうど 3 行で、「先に入れる PR」と「決めてほしいこと」の行が決めた形のときだけ true になる。
 */
export function readDecision(body: string | null) {
  const sections = typeof body !== "string" ? [] : body.replace(/<!--[^]*?-->/g, "").split(/^##[ \t]+/m).slice(1)
    .filter(section => /^判断してほしいこと[ \t]*\r?\n/.test(section));
  const lines = sections.length !== 1 ? [] : sections[0].trim().split(/\r?\n/).slice(1).filter(line => line.trim())
    .map(line => line.replace(/^ {0,3}[-*+][ \t]+/, "").trimEnd());
  const answer = lines.map(line => /^マージしてよいか[ \t]*[：:][ \t]*(.*)$/.exec(line)?.[1]).find(text => text !== undefined);
  const merge: "よい" | "まだ" | "未記入" = !answer ? "未記入" : answer.startsWith("よい") ? "よい" : "まだ";
  const before = references(body, "before");
  const [, first = "", rest = ""] = lines;
  const open = /^決めてほしいこと(?:、後に回したこと)?[ \t]*[：:][ \t]*(.*)$/.exec(rest)?.[1];
  const complete = lines.length === 3 && answer !== undefined && open !== undefined &&
    /^先に入れる[ \t]+PR[ \t]*[：:][ \t]*(?:なし|#[1-9]\d*)/.test(first) && (!first.includes("#") || before.length > 0);
  return { merge, before, undecided: open !== "なし", complete };
}
