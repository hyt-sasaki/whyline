import { withCheckPage } from "./browser.ts";
import type { Edge } from "./deps.ts";
import { levelNames } from "./levels.ts";
import { checkCoupling, checkMap, checkSections, markupViolations, overflows, recordViolations } from "./page.ts";

const widths = [360, 900];
/** サンプルの <h2> に付けた id。 */
const ids = ["digest", "background", "how", "health", "checked"];

/** figure は「要点」の図に付けた番号。文書だけの PR では null。gone は、その図の「検査」の段にある赤い名前。 */
export type Report = { violations: string[]; fixes: string[]; figure: number[] | null; gone: string[] };

/** edges は、結合の図と照らし合わせる依存の一覧。 */
export async function check(html: string, edges: Edge[] | null = null): Promise<Report> {
  return withCheckPage(async page => {
    const markup = await page.evaluate(markupViolations, html);
    // GitHub に載らない要素は描き方も変えるので、消してから残りを調べる。
    if (markup.length) return { violations: markup, fixes: [], figure: null, gone: [] };
    const violations: string[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.setContent(html, { waitUntil: "load", timeout: 10_000 });
      const errors = await page.evaluate(recordViolations);
      await page.evaluate(() => {
        for (const details of document.querySelectorAll("details")) {
          // 同じ name の項目が互いに閉じないよう、調べている間だけグループを外す。
          details.removeAttribute("name");
          details.open = true;
        }
        return document.fonts.ready;
      });
      errors.push(...await page.evaluate(overflows));
      if (width === widths[0]) violations.push(...await page.evaluate(checkMap, edges));
      // 文字の幅はフォントで変わる。ほかの環境の広いフォントでも収まるかを、1 割大きくして調べる。
      await page.evaluate(() => {
        const sizes = [...document.querySelectorAll<SVGElement>("svg text, svg tspan, svg textPath")]
          .map((label) => ({ label, size: Number.parseFloat(getComputedStyle(label).fontSize) }));
        for (const { label, size } of sizes) label.style.setProperty("font-size", `${size * 1.1}px`, "important");
      });
      const wide = (await page.evaluate(overflows)).filter(error => !errors.includes(error));
      violations.push(...errors.map(error => `幅 ${width}px: ${error}`), ...wide.map(error => `幅 ${width}px で文字を 1 割大きくすると: ${error}`));
    }
    // 結合の判定と節は、画面の幅によらない。
    const coupling = await page.evaluate(checkCoupling);
    const sections = await page.evaluate(checkSections, { ids, levels: levelNames });
    return { violations: [...violations, ...coupling.errors, ...sections.errors], fixes: coupling.fixes, figure: sections.figure, gone: sections.gone };
  });
}
