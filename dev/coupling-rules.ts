import { readFileSync } from "node:fs";
import { marked } from "marked";

const source = new URL("../.apm/skills/design-viewpoints/viewpoints/VIEW-8q3d.coupling-balance.md", import.meta.url);
const slot = /(<div class="table" data-coupling-rules>)[^]*?(<\/div>)/;

// 判定の基準は観点のファイルにだけ書く。explainer は 1 ファイルで読めるように、その文を差し込む。
export function insertCouplingRules(html: string): string {
  if (!slot.test(html)) return html;
  const rules = /<!-- ここから：[^]*?-->\n([^]*?)<!-- ここまで：/.exec(readFileSync(source, "utf8"))?.[1];
  if (!rules) throw new Error("VIEW-8q3d に、explainer へ差し込む範囲の印（ここから・ここまで）がありません");
  const rendered = marked.parse(rules, { async: false });
  return html.replace(slot, (_, open: string, close: string) => `${open}\n${rendered}${close}`);
}
