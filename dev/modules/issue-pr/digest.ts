import { readFileSync } from "node:fs";

const skill = new URL("../../../.apm/skills/pr-writing/SKILL.md", import.meta.url);
const quote = (names: string[]) => names.map(name => `「${name}」`).join("");
const weakenedOnly = "弱めた検査";
const decided = "AI が自分で決めたこと";

/** PR の本文の「要点」に置く項目。書くのはスキルのテーブルだけにして、ここでは読む。 */
function digestItems(): string[] {
  const section = /^### 要点$([^]*?)^### /m.exec(readFileSync(skill, "utf8"))?.[1] ?? "";
  const items = [...section.matchAll(/^\| ([^|]+) \|/gm)].map(([, name]) => name).filter(name => !/^(?:項目|-+)$/.test(name));
  if (!items.length || !items.includes(decided)) throw new Error("pr-writing スキルの「要点」に、項目のテーブルがありません");
  return items;
}

/** ①、② の番号を数にする。 */
const circled = (text: string) => [...new Set([...text.matchAll(/[①-⑳]/g)].map(([mark]) => mark.codePointAt(0)! - 0x245f))].sort((a, b) => a - b);
const show = (numbers: number[]) => numbers.map(n => String.fromCodePoint(n + 0x245f)).join("、") || "なし";

/** 説明ページの「要点」の図に付けた番号。見出しの文字は変わるので、節は id で見つける。文書だけの PR のページには「要点」がないので undefined。 */
export function figureNumbers(html: string): number[] | undefined {
  const body = html.replace(/<!--[^]*?-->/g, "");
  const section = (id: string) =>
    new RegExp(`<h2[^>]*\\sid=["']?${id}["'\\s>][^]*?(?=<h2|$)`).exec(body)?.[0];
  const figure = section("digest") ?? "";
  if (!figure && !section("health")) return;
  return [...new Set([...figure.matchAll(/<em>(\d+)<\/em>/g)].map(([, n]) => Number(n)))].sort((a, b) => a - b);
}

/** PR の本文の「要点」に足りないものと、その直し方。figure は、説明ページの図の番号。 */
export function digestProblems(markdown: string | null, figure?: number[]): string[] {
  const body = (markdown ?? "").replace(/\r\n?/g, "\n").replace(/<!--[^]*?-->/g, "");
  const sections = body.split(/^## +/m).slice(1).map(text => ({ title: text.split("\n", 1)[0].trim(), text: text.slice(text.indexOf("\n") + 1) }));
  const at = sections.findIndex(({ title }) => title === "要点");
  const evidence = sections.findIndex(({ title }) => title === "動いた証拠");
  if (at < 0 || (evidence >= 0 && evidence < at)) {
    return ["PR の本文の「## 動いた証拠」の前に「## 要点」を足してください。書くことは pr-writing スキルの「要点」にあります"];
  }
  const items = digestItems();
  const found = sections[at].text.split(/^[-*] +(?=\*\*)/m).slice(1).map(text => {
    const [, name = "", content = ""] = /^\*\*(.+?)[：:]?\*\*[：:]?([^]*)$/.exec(text) ?? [];
    return { name, content: content.trim() };
  });
  const names = found.map(({ name }) => name);
  const problems: string[] = [];
  if (names.join() !== weakenedOnly && names.join() !== items.join()) {
    problems.push(`PR の本文の「要点」に、${quote(items)}を、この順に、省かずに書いてください（いまは${quote(names) || "ない"}）。` +
      "差分を読む場所だけを変えた PR では「弱めた検査」だけにします");
  }
  for (const { name, content } of found) {
    if (!content) problems.push(`PR の本文の「要点」の「${name}」に中身を書いてください。当てはまるものがなければ「なし」と書きます`);
  }
  const numbers = circled(found.find(({ name }) => name === decided)?.content ?? "");
  if (figure && numbers.join() !== figure.join()) {
    problems.push(`「AI が自分で決めたこと」の番号が、PR の本文（${show(numbers)}）と図（${show(figure)}）で違います。両方を同じ番号にしてください`);
  }
  return problems;
}
