import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { withCheckPage } from "../../modules/external/check-browser.ts";
import { insertCouplingRules, rulesMarker } from "./coupling-rules.ts";
import type { DependencyDiff } from "./deps-diff.ts";
import { levelNames } from "./levels.ts";

const widths = [360, 900];
const sample = new URL("../../../.apm/skills/issue-pr-artifacts/references/explainer.html", import.meta.url);

/** 掲載の処理に渡す、ページから読んだ番号と、「要点」の図の「検査」の段にある赤い名前。 */
export type ExplainerReport = { fixes: string[]; figure: number[] | null; gone: string[] };

function markupViolations(html: string): string[] {
  // #327 で値を付けて GitHub に載せられた属性。SVG の viewBox なども小文字で照合する。
  const allowedAttributes = new Set([
    "align", "alignment-baseline", "alt", "border", "cellpadding", "cellspacing", "charset", "checked",
    "class", "clip-path", "clip-rule", "color", "colspan", "content", "cx", "cy", "d", "datetime",
    "decoding", "dir", "dominant-baseline", "dx", "dy", "fill", "fill-opacity", "fill-rule", "filter",
    "font-family", "font-size", "font-size-adjust", "font-stretch", "font-style", "font-variant",
    "font-weight", "for", "gradienttransform", "gradientunits", "height", "href", "id", "lang",
    "letter-spacing", "loading", "marker-end", "marker-mid", "marker-start", "markerheight", "markerunits",
    "markerwidth", "name", "offset", "opacity", "open", "orient", "points", "preserveaspectratio", "r",
    "refx", "refy", "rel", "role", "rowspan", "rx", "ry", "scope", "span", "src", "start", "stddeviation",
    "stop-color", "stop-opacity", "stroke", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap",
    "stroke-linejoin", "stroke-miterlimit", "stroke-opacity", "stroke-width", "style", "tabindex", "target",
    "text-anchor", "text-decoration", "text-overflow", "text-rendering", "title", "transform", "type",
    "valign", "vector-effect", "version", "viewbox", "width", "x", "x1", "x2", "xlink:href", "xmlns",
    "xmlns:xlink", "y", "y1", "y2",
  ]);
  const errors: string[] = [];
  const roots: ParentNode[] = [new DOMParser().parseFromString(html, "text/html")];
  for (const root of roots) {
    for (const element of root.querySelectorAll("*")) {
      // template の中身は文書とは別のツリーにある。
      if (element instanceof HTMLTemplateElement) roots.push(element.content);
      // form では子の name が localName や属性を読むメソッドを隠すことがある。
      const tag = element instanceof HTMLFormElement ? "form" : element.localName;
      if (tag === "script") {
        errors.push("GitHub に載らないため、<script> 要素を消してください。開閉には <details> を使ってください");
      }
      for (const rawName of Element.prototype.getAttributeNames.call(element)) {
        const name = rawName.toLowerCase();
        if (allowedAttributes.has(name) || name.startsWith("data-") || name.startsWith("aria-")) continue;
        if (name === "value") {
          errors.push(`GitHub に載らないため、<${tag}> の value 属性を消してください。選択肢は id と CSS の :checked で見分けてください`);
        } else if (name.startsWith("on")) {
          errors.push(`GitHub に載らないため、<${tag}> の ${name} 属性を消してください`);
        } else if (Element.prototype.getAttribute.call(element, rawName) !== "") {
          // 解析後は disabled と disabled="" を区別できないので、空の属性は value と on… だけを断る。
          errors.push(`<${tag}> の ${rawName} 属性は GitHub に載せられる属性の一覧にありません。` +
            "CSS の style に移すか、消してください。載ることを確かめた属性は一覧に足してください");
        }
      }
    }
  }
  return errors;
}

function recordViolations(): string[] {
  const visible = (el: Element) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const heading = [...document.querySelectorAll(":is(h1,h2,h3,h4,h5,h6)#checked")].find(visible);
  const errors: string[] = [];
  if (!heading) errors.push("確認の記録に、id が checked の見出しを追加してください");

  // 件数を strong などで囲んでも読めるよう、見出しより前の表示中のテキストをつなぐ。
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  const before: string[] = [];
  for (let node = walker.nextNode(); node && node !== heading; node = walker.nextNode()) {
    if (!(node instanceof Text)) continue;
    const parent = node.parentElement;
    if (parent && !parent.closest("details") && visible(parent)) before.push(node.textContent ?? "");
  }
  if (!/未検証\s*\d+\s*件/.test(before.join(""))) {
    errors.push("id が checked の見出しの前に「未検証 N 件」（0 件も）を折りたたまずに追加してください");
  }
  return errors;
}

/** 節の id がサンプルにあるもので、「要点」の図に 4 段が決めた順に並んでいるか。figure は図に付けた番号で、文書だけの PR では null。gone は「検査」の段の赤い名前。 */
function checkSections({ sample, levels }: { sample: string; levels: string[] }): { errors: string[]; figure: number[] | null; gone: string[] } {
  const text = (element: Element) => element.textContent?.trim() ?? "";
  const quote = (names: string[]) => names.map((name) => `「${name}」`).join("");
  const sections = [...document.querySelectorAll("h2")];
  const ids = [...new DOMParser().parseFromString(sample, "text/html").querySelectorAll("h2")].map(({ id }) => id);
  // id は画面に出ない。書き間違いを見逃すと、その節の検査が黙って飛ばされる。
  const errors = sections.filter(({ id }, i) => !ids.includes(id) || sections.findIndex((section) => section.id === id) < i)
    .map((section) => `h2 の見出し「${text(section)}」の id（いまは${section.id || "ない"}）を、${quote(ids)}のうち、ほかの見出しと重ならないものにしてください。id は issue-pr-artifacts スキルのサンプルの見出しから写します`);
  const digest = sections.find(({ id }) => id === "digest");
  if (!digest) {
    // 文書だけの PR には、健康状態の節も要点もない。
    if (!sections.some(({ id }) => id === "health")) return { errors, figure: null, gone: [] };
    errors.push("どこに触れたかを見せる、id が digest の見出しを最初の節に追加し、mise run summary:diff -- <base> <head> --map が作る図を置いてください。描き方は issue-pr-artifacts スキルにあります");
    return { errors, figure: [], gone: [] };
  }
  if (digest !== sections[0]) errors.push("id が digest の見出しを、最初の節に移してください");
  const found: string[] = [];
  const figure = new Set<number>();
  const gone = new Set<string>();
  for (let next = digest.nextElementSibling; next && !next.matches("h2"); next = next.nextElementSibling) {
    found.push(...[...next.querySelectorAll(".level > b")].map(text));
    for (const mark of next.querySelectorAll("em")) if (/^\d+$/.test(text(mark))) figure.add(Number(text(mark)));
    for (const name of [...next.querySelectorAll(".level > b")].filter((name) => text(name) === "検査")) {
      const copy = name.parentElement!.cloneNode(true) as Element;
      // 名前の横に付けた番号（①など）は、名前に入れない。
      for (const mark of copy.querySelectorAll("em")) if (/^\d+$/.test(text(mark))) mark.remove();
      for (const red of copy.querySelectorAll(".gone, .gone *")) if (text(red)) gone.add(text(red).replace(/\s+/g, " "));
    }
  }
  // 「差分を読む」場所だけを変えた PR では、検査の段だけでよい。
  if (found.join() !== "検査" && found.join() !== levels.join()) {
    errors.push(`id が digest の節の図に、${quote(levels)}の段を、この順に、省かずに置いてください（いまは${quote(found) || "ない"}）。差分を読む場所だけを変えた PR では「検査」だけにします`);
  }
  return { errors, figure: [...figure].sort((a, b) => a - b), gone: [...gone] };
}

function checkCoupling(marker: string) {
  const errors: string[] = [];
  const fixes = new Set<string>();
  const slots = document.querySelectorAll("div.table[data-coupling-rules]");
  if (document.querySelector(".verdicts") && (slots.length !== 1 || !slots[0].innerHTML.startsWith(marker))) {
    errors.push('結合の判定の基準を書き写さず、<div class="table" data-coupling-rules></div> を置いてください。検査が VIEW-8q3d の文を差し込みます');
  }
  for (const item of document.querySelectorAll(".verdicts > li")) {
    // 直す前と後を並べた判定は、最後の行がいまの判定になる。
    const last = [...item.querySelectorAll(".verdict")].at(-1);
    const verdict = last?.textContent?.split("→").at(-1)?.trim();
    if (!last || !/^(要注意|様子見)/.test(verdict ?? "")) continue;
    const range = document.createRange();
    range.selectNodeContents(item);
    range.setStartAfter(last);
    const text = range.toString();
    const outcomes = [...text.matchAll(/(直す PR|弱められない|作りすぎ|このままにする理由)：/g)];
    if (outcomes.length === 1) {
      const [label] = outcomes;
      const value = text.slice(label.index + label[0].length).split(/備え：|弱い形：/, 1)[0].trim();
      if (label[1] === "直す PR") {
        const number = /^#([1-9]\d*)\b/.exec(value)?.[1];
        if (number) {
          fixes.add(number);
          continue;
        }
      } else if (label[1] !== "このままにする理由" && value) continue;
    }
    const name = item.querySelector("b")?.textContent?.trim() ?? "";
    errors.push(`結合「${name}」が${verdict}のままです。この PR で弱い形に直してください。` +
      "一緒に直せないなら、上に積む PR か main から出す PR で直し、「直す PR：#番号」と書いてください。" +
      "残してよいのは「弱められない：」か「作りすぎ：」の条件に当てはまるときだけで、どれか 1 つを書きます" +
      "（条件は VIEW-8q3d の「弱い形に移す」）");
  }
  return { errors, fixes: [...fixes] };
}

function violations(): string[] {
  const errors: string[] = [];
  const root = document.documentElement;
  const width = root.clientWidth;
  const contentWidth = Math.max(root.scrollWidth, document.body.scrollWidth);
  if (contentWidth > width) errors.push(`ページの横幅: ${contentWidth}px が ${width}px を超えています`);

  function inFrame(text: SVGTextElement, frame: SVGGraphicsElement): DOMPoint[] {
    const { x, y, width, height } = text.getBBox();
    const textMatrix = text.getScreenCTM();
    const frameMatrix = frame.getScreenCTM();
    if (!textMatrix || !frameMatrix) throw new Error("SVG の座標を取得できません");
    const transform = frameMatrix.inverse().multiply(textMatrix);
    return [new DOMPoint(x, y), new DOMPoint(x + width, y), new DOMPoint(x, y + height), new DOMPoint(x + width, y + height)]
      .map((point) => point.matrixTransform(transform));
  }

  function contains(rect: DOMRect, point: DOMPoint, margin = 0): boolean {
    return point.x >= rect.x - margin && point.x <= rect.x + rect.width + margin &&
      point.y >= rect.y - margin && point.y <= rect.y + rect.height + margin;
  }

  function inferredRect(text: SVGTextElement, svg: SVGSVGElement): SVGRectElement | undefined {
    if (text.getNumberOfChars() === 0) return;
    const start = text.getStartPositionOfChar(0);
    const x = text.x.baseVal.length ? text.x.baseVal.getItem(0).value : start.x;
    const y = text.y.baseVal.length ? text.y.baseVal.getItem(0).value : start.y;
    const anchor = new DOMPoint(x, y).matrixTransform(text.getScreenCTM() ?? new DOMMatrix());
    const candidates = [...svg.querySelectorAll("rect")].filter((rect) => {
      const matrix = rect.getScreenCTM();
      return rect.ownerSVGElement === svg && rect.getClientRects().length > 0 &&
        matrix !== null && contains(rect.getBBox(), anchor.matrixTransform(matrix.inverse()));
    });
    return candidates.sort((a, b) => area(a) - area(b))[0];
  }

  function area(shape: SVGGraphicsElement): number {
    const box = shape.getBoundingClientRect();
    return box.width * box.height;
  }

  const svgs = [...document.querySelectorAll("svg")];
  for (const text of document.querySelectorAll<SVGTextElement>("svg text")) {
    const svg = text.ownerSVGElement;
    const label = text.textContent?.replace(/\s+/g, " ").trim();
    if (!svg || !label || !text.getClientRects().length || getComputedStyle(text).visibility === "hidden") continue;

    const place = `SVG ${svg.id ? "#" + svg.id : svgs.indexOf(svg) + 1} の文字「${label}」`;
    const view = svg.viewBox.baseVal;
    const bounds = view.width && view.height
      ? new DOMRect(view.x, view.y, view.width, view.height)
      : new DOMRect(0, 0, svg.width.baseVal.value, svg.height.baseVal.value);
    if (!inFrame(text, svg).every((point) => contains(bounds, point, 0.5))) {
      errors.push(`${place} が viewBox からはみ出しています`);
    }

    const target = text.getAttribute("data-explainer-shape");
    const explicit = target === null ? null : document.getElementById(target);
    if (target !== null && (!(explicit instanceof SVGGeometryElement) || explicit.ownerSVGElement !== svg)) {
      errors.push(`${place}: 同じ図で図形 #${target} が見つかりません`);
      continue;
    }
    const shape = explicit instanceof SVGGeometryElement ? explicit : inferredRect(text, svg);
    if (shape && !inFrame(text, shape).every((point) =>
      contains(shape.getBBox(), point, 0.5) && (shape instanceof SVGRectElement || shape.isPointInFill(point)))) {
      const id = shape.id ? "#" + shape.id : `(${shape.getBBox().x}, ${shape.getBBox().y})`;
      errors.push(`${place} が図形 ${id} からはみ出しています`);
    }
  }
  return errors;
}

function mapViolations(diff: DependencyDiff | null): string[] {
  const maps = document.querySelectorAll("svg[data-deps-map]");
  const marked = [...document.querySelectorAll("svg :is([data-from], [data-to], [data-change])")];
  if (!diff) {
    return maps.length || marked.length ? ["依存の地図を照合するには --deps <base> <head> を指定してください"] : [];
  }
  if (maps.length !== 1) return ["依存の地図を示す svg[data-deps-map] を1つ置いてください"];
  const map = maps[0];
  const key = (from: string, to: string) => JSON.stringify([from, to]);
  const expected = new Map(diff.edges.map((edge) => [key(edge.from, edge.to), edge.change]));
  const drawn = new Set<string>();
  const errors: string[] = [];
  // A nonzero SVG path can still paint nothing. Use the browser's color parser
  // so CSS colors with zero alpha are treated alike regardless of notation.
  const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function hasPaintedStroke(line: SVGGeometryElement): boolean {
    const style = getComputedStyle(line);
    if (!pixel || !CSS.supports("color", style.stroke) ||
        !(parseFloat(style.strokeWidth) > 0 && parseFloat(style.strokeOpacity) > 0)) return false;
    for (let element: Element | null = line; element; element = element.parentElement) {
      if (parseFloat(getComputedStyle(element).opacity) === 0) return false;
    }
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = style.stroke;
    pixel.fillRect(0, 0, 1, 1);
    return pixel.getImageData(0, 0, 1, 1).data[3] > 0;
  }
  for (const line of marked) {
    const from = line.getAttribute("data-from");
    const to = line.getAttribute("data-to");
    const change = line.getAttribute("data-change");
    const name = (from ?? "?") + " → " + (to ?? "?");
    if (!(line instanceof SVGGeometryElement) || line.ownerSVGElement !== map ||
        !line.matches("line, path, polyline") || !line.getClientRects().length ||
        getComputedStyle(line).visibility !== "visible" || line.getTotalLength() === 0 || !hasPaintedStroke(line)) {
      errors.push(name + "（変更の地図で色と太さのある見える線に指定してください）");
      continue;
    }
    if (!from || !to || !change) {
      errors.push(name + "（data-from・data-to・data-change をすべて指定してください）");
      continue;
    }
    const id = key(from, to);
    const wanted = expected.get(id);
    if (!wanted) errors.push(name + "（依存差分の JSON にない辺）");
    else if (wanted !== change) errors.push(name + `（data-change は ${wanted}、図は ${change}）`);
    if (drawn.has(id)) errors.push(name + "（同じ辺が重複）");
    drawn.add(id);
  }
  for (const { from, to, change } of diff.edges) {
    if (change !== "unchanged" && !drawn.has(key(from, to))) errors.push(`${from} → ${to}（${change} の辺が図にない）`);
  }
  return errors;
}

async function main(): Promise<void> {
  const [file, ...args] = process.argv.slice(2);
  const report = args[0] === "--report";
  const reportFile = report ? args[1] : undefined;
  const [flag, base, head, ...extra] = report ? args.slice(2) : args;
  if (!file || (report && !reportFile) ||
      (flag !== undefined && (flag !== "--deps" || !base || !head || extra.length))) {
    throw new Error("使い方: mise run explainer:check -- <file.html> [--report <file.json>] [--deps <base> <head>]");
  }
  await withCheckPage(async page => {
    const original = await readFile(file, "utf8");
    const html = insertCouplingRules(original);
    const markupErrors = await page.evaluate(markupViolations, html);
    if (markupErrors.length) {
      for (const error of markupErrors) console.error(`${file}: ${error}`);
      process.exitCode = 1;
      return;
    }
    const diff = base && head ? JSON.parse(execFileSync(process.execPath,
      [fileURLToPath(new URL("./deps-diff.ts", import.meta.url)), base, head, "--json"], {
        encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
      })) as DependencyDiff : null;
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.setContent(html, { waitUntil: "load", timeout: 10_000 });
      const errors = await page.evaluate(recordViolations);
      await page.evaluate(() => {
        for (const details of document.querySelectorAll("details")) {
          // 同じ name の項目が互いに閉じないよう、検査中だけグループを外す。
          details.removeAttribute("name");
          details.open = true;
        }
        return document.fonts.ready;
      });
      errors.push(...await page.evaluate(violations), ...await page.evaluate(mapViolations, diff));
      // A narrow fit with one platform's system font can overflow with wider glyphs.
      await page.evaluate(() => {
        const sizes = [...document.querySelectorAll<SVGElement>("svg text, svg tspan, svg textPath")]
          .map((label) => ({ label, size: Number.parseFloat(getComputedStyle(label).fontSize) }));
        for (const { label, size } of sizes) label.style.setProperty("font-size", `${size * 1.1}px`, "important");
      });
      const wideTextErrors = (await page.evaluate(violations)).filter((error) => !errors.includes(error));
      for (const error of errors) console.error(`${file}:${width}px: ${error}`);
      for (const error of wideTextErrors) console.error(`${file}:${width}px: ${error}（文字サイズ110%）`);
      if (errors.length || wideTextErrors.length) process.exitCode = 1;
      else console.log(`${file}:${width}px: はみ出しなし`);
    }
    // 結合の判定と節は画面の幅によらない。掲載の処理が HTML を読み直さなくて済むよう、ここで読んだ番号を渡す。
    const { errors, fixes } = await page.evaluate(checkCoupling, rulesMarker);
    const sections = await page.evaluate(checkSections, { sample: await readFile(sample, "utf8"), levels: [...levelNames] });
    errors.push(...sections.errors);
    for (const error of errors) console.error(`${file}: ${error}`);
    if (errors.length) process.exitCode = 1;
    if (process.exitCode) return;
    if (html !== original) {
      await writeFile(file, html);
      console.log(`${file}: 結合の判定の基準を VIEW-8q3d から差し込みました`);
    }
    if (reportFile) await writeFile(reportFile, JSON.stringify({ fixes, figure: sections.figure, gone: sections.gone } satisfies ExplainerReport), { flag: "wx" });
  });
}

try {
  await main();
} catch (error) {
  console.error("explainer を検査できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
