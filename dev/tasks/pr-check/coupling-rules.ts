import { readFileSync } from "node:fs";
import { marked } from "marked";

const source = new URL("../../../.apm/skills/design-viewpoints/viewpoints/VIEW-8q3d.coupling-balance.md", import.meta.url);
const slot = /(<div class="table" data-coupling-rules>)([^]*?)(<\/div>)/;
export const rulesMarker = "<!-- VIEW-8q3d -->";

// 判定の基準は観点のファイルにだけ書く。explainer は 1 ファイルで読めるように、その文を差し込む。
export function insertCouplingRules(html: string, viewpoint?: string): string {
  // 空欄か、前に差し込んだ欄だけを書き換える。手書きの基準は残して検査で知らせる。
  const previous = slot.exec(html)?.[2].trim();
  if (previous === undefined || (previous && !previous.startsWith(rulesMarker))) return html;
  const content = viewpoint ?? readFileSync(source, "utf8");
  const rules = /<!-- ここから：`explainer`[^\n]*-->\r?\n([^]*?)<!-- ここまで：`explainer`/.exec(content)?.[1];
  if (!rules?.trim()) throw new Error("VIEW-8q3d に、explainer へ差し込む範囲の印（ここから・ここまで）がありません");
  const rendered = marked.parse(rules, { async: false });
  return html.replace(slot, (_, open: string, _body: string, close: string) => `${open}${rulesMarker}\n${rendered}${close}`);
}
