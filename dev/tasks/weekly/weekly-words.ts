import { gitOutput } from "../../modules/external/git.ts";
import { day } from "../../modules/github/dates.ts";
import { readOpenedPulls } from "../../modules/github/issues.ts";
import { inline } from "../../modules/github/markup.ts";
import { readWordRules, type WordRule } from "../../modules/issue-pr/public.ts";
import { jsonLine } from "./json-line.ts";

type Pull = Pick<ReturnType<typeof readOpenedPulls>[number], "number" | "title" | "body">;

const days = 7;
const shown = 5;
const folder = ".yomiyasu-words";
const wordsFile = "words.jsonl";

// 試し読みの記録を書き始めた PR #505 が main に入った時刻と、その commit。続けるかを管理者が決めたら、trial で始まる処理ごと消す。
const trialStart = { at: Date.parse("2026-12-29T12:30:49Z"), commit: "66daa55a36d322494173548b910b388f866a7648" };
const trialDays = 28;

/** PR の本文の最後に 1 行だけある、試し読みの記録（書き方は pr-writing スキル）。 */
function readRecord({ body }: Pull) {
  const match = /^<!-- 試し読み: 直した=(はい|いいえ) 言葉=(.+) -->\s*$/m.exec(body ?? "");
  if (!match) return undefined;
  const words = match[2].split("、").map(word => word.trim().replace(/。$/, "")).filter(word => word && word !== "なし");
  return { fixed: match[1] === "はい", words: new Set(words) };
}

// 一覧には、あとに続く助詞まで見るものがある。言葉だけの記録にも当てるため、助詞を付けても調べる。
const matches = ({ pattern }: WordRule, word: string) => word.search(pattern) >= 0 || (word + "を").search(pattern) >= 0;

/** 言葉を使った 1 文。見出しだけに出る言葉なら見出しを返す。 */
function findSentence(word: string, pulls: Pull[]) {
  const lines = pulls.flatMap(({ title, body }) => [...(body ?? "").replace(/<!--[^]*?-->/g, "").split(/\r?\n/), title])
    .filter(line => line.includes(word)).sort((a, b) => Number(a.startsWith("#")) - Number(b.startsWith("#")));
  if (!lines.length) return undefined;
  return { heading: lines[0].startsWith("#"), text: (lines[0].split(/(?<=。)/).find(part => part.includes(word)) ?? lines[0]).trim() };
}

function quote(word: string, pulls: Pull[]): string {
  const found = findSentence(word, pulls);
  if (!found) return "いまの本文にはありません（直して消えたか、記録と本文で書き方が違います）";
  const { heading, text } = found;
  const start = Math.max(0, text.indexOf(word) - 50);
  const end = start + word.length + 100;
  const part = text.slice(start, end).replace(/^[#>*|\s-]+/, "").replace(/\*\*|\s*\|\s*/g, " ").trim();
  return (heading ? "見出し " : "") + inline((start ? "…" : "") + part + (end < text.length ? "…" : ""));
}

/** Artifacts に載せられる形にする。長い URL と画像の書き方は載せるのを断られるので、URL は 80 字で切って後ろに空白を入れ、画像はリンクに変える。 */
const postable = (text: string) => text.replace(/\p{Cc}/gu, " ").replaceAll("![", "[")
  .replace(/(?:[a-z][a-z\d+.-]*:\/\/|www\.)[!#-;=?-[\]-~]*/gi, url => (url.length > 80 ? url.slice(0, 80) + "…" : url) + " ");

/** 7 日分の全部の PR と言葉。1 行に PR 1 本で、報告に出さない言葉も残す。 */
function recordLines(pulls: Pull[]): string {
  return pulls.map(pull => {
    const record = readRecord(pull);
    return jsonLine(record ? {
      pr: pull.number, checked: true, fixed: record.fixed,
      words: [...record.words].map(word => ({ word: postable(word), sentence: postable(findSentence(word, [pull])?.text ?? "") || null })),
    } : { pr: pull.number, checked: false }) + "\n";
  }).join("");
}

function candidates(pulls: Pull[], rules: WordRule[], allowed: Set<string>): string {
  const found = new Map<string, Pull[]>();
  let missing = 0;
  for (const pull of pulls.toReversed()) {
    const record = readRecord(pull);
    if (!record) missing++;
    for (const word of record?.words ?? []) {
      if (!allowed.has(word) && !rules.some(rule => matches(rule, word))) found.set(word, [...found.get(word) ?? [], pull]);
    }
  }
  const words = [...found].sort(([, a], [, b]) => b.length - a.length);
  const more = words.length > shown ? `そのうち、PR の本数が多い ${shown} 個を示します。` : "";
  return [
    `この ${days} 日の試し読みで、分かりにくいとされた言葉` + (words.length
      ? `は ${words.length} 個です。${more}1 個ずつに言い換えの案を書き足し、言い換えるか残すかを管理者に選んでもらってください。` : "：なし"),
    ...words.slice(0, shown).map(([word, used]) => `  - 「${inline(word)}」　PR ${used.length} 本　使われた文：${quote(word, used)}`),
    ...words.length ? [`  - 管理者が選んだら、言い換える言葉を \`${folder}/flag.txt\`（ふつうの意味でも使う言葉は、句の形にする）に、残す言葉を \`${folder}/allow.txt\` に足す PR を出してください。管理者がこの報告の Issue のコメントで挙げた言葉も、同じ PR で足してください。`] : [],
    ...words.length || missing ? [`  - 試し読みの記録がない PR は ${missing} 本です。`] : [],
    `  - すべての PR の記録は \`${wordsFile}\` にあります。この Issue の Artifacts に載せてください。`,
  ].join("\n");
}

/** 試し読みを続けるかを決めるための 3 つの数。 */
function trialResult(pulls: Pull[], rules: WordRule[], before: WordRule[]): string {
  const records = pulls.flatMap(pull => readRecord(pull) ?? []);
  const fixed = records.filter(record => record.fixed).length;
  const words = new Set(records.flatMap(record => [...record.words]));
  const key = ({ pattern }: WordRule) => pattern.source;
  const known = new Set(before.map(key));
  const added = rules.filter(rule => !known.has(key(rule)));
  const chosen = added.filter(rule => [...words].some(word => matches(rule, word))).length;
  return [
    `試し読みを始めて ${trialDays} 日たちました。続けるか、やめるかを管理者に決めてもらってください。` +
      (fixed * 10 < records.length ? "文を直した PR が 10 本に 1 本より少ないので、やめることを勧めます。" : ""),
    `  - 試し読みをした PR は ${records.length} 本です。そのうち文を直した PR は ${fixed} 本です。`,
    `  - 試し読みで見つかり、管理者が言い換えると選んだ言葉は ${chosen} 個です。`,
    `  - 試し読みでは見つからず、管理者が読んで気づいた言葉は ${added.length - chosen} 個です。`,
  ].join("\n");
}

/** 点検までの 7 日に開いた PR の試し読みの記録から、管理者に選んでもらう言葉を挙げる。 */
export function weeklyWords(now: number, commit: string, read = readOpenedPulls, show = (ref: string) => gitOutput(["show", ref], { stdio: "pipe", timeout: 15_000 })) {
  try {
    const rulesAt = (at: string) => {
      const { rules, warnings } = readWordRules(folder, file => show(`${at}:${file}`));
      if (warnings.length) throw new Error(warnings[0]);
      return rules;
    };
    const rules = rulesAt(commit);
    const allowed = new Set(show(`${commit}:${folder}/allow.txt`).split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#")));
    const from = Math.max(now - days * day, trialStart.at);
    const trialEnded = now >= trialStart.at + trialDays * day;
    const pulls = read(trialEnded ? trialStart.at : from, now);
    const recent = pulls.filter(({ created_at }) => Date.parse(created_at) >= from);
    const summary = [candidates(recent, rules, allowed)];
    if (trialEnded) summary.push(trialResult(pulls, rules, rulesAt(trialStart.commit)));
    return { summary, details: "", files: { [wordsFile]: recordLines(recent) } };
  } catch {
    return {
      summary: ["未集計 試し読みで分かりにくいとされた言葉"],
      details: `## 試し読みで分かりにくいとされた言葉\n\nPR の一覧か \`${folder}/\` を読めなかったため未集計です。gh の認証・通信と、点検した commit の \`${folder}/\` を確認してください。`,
    };
  }
}
