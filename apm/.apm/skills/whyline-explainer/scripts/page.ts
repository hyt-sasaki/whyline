// ブラウザーの中で動かす関数。1 つずつ送るので、ほかの関数や import は使えない。

/** GitHub に載らない要素と属性。 */
export function markupViolations(html: string): string[] {
  // 値を付けて GitHub に載せられた属性。SVG の viewBox なども小文字で照合する。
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

/** 未検証の件数と、確かめたことの節。 */
export function recordViolations(): string[] {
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

/** 節の id が決めたもので、「要点」の図に 4 段が決めた順に並んでいるか。figure は図に付けた番号で、文書だけの PR では null。gone は「検査」の段の赤い名前。 */
export function checkSections({ ids, levels }: { ids: string[]; levels: string[] }): { errors: string[]; figure: number[] | null; gone: string[] } {
  const text = (element: Element) => element.textContent?.trim() ?? "";
  const quote = (names: string[]) => names.map((name) => `「${name}」`).join("");
  const sections = [...document.querySelectorAll("h2")];
  // id は画面に出ない。書き間違いを見逃すと、その節の検査が黙って飛ばされる。
  const errors = sections.filter(({ id }, i) => !ids.includes(id) || sections.findIndex((section) => section.id === id) < i)
    .map((section) => `h2 の見出し「${text(section)}」の id（いまは${section.id || "ない"}）を、${quote(ids)}のうち、ほかの見出しと重ならないものにしてください。id はサンプルの見出しから写します`);
  const digest = sections.find(({ id }) => id === "digest");
  if (!digest) {
    // 文書だけの PR には、健康状態の節も要点もない。
    if (!sections.some(({ id }) => id === "health")) return { errors, figure: null, gone: [] };
    errors.push("どこに触れたかを見せる、id が digest の見出しを最初の節に追加し、4 段の図を置いてください。描き方は SKILL.md の「要点」にあります");
    return { errors, figure: [], gone: [] };
  }
  if (digest !== sections[0]) errors.push("id が digest の見出しを、最初の節に移してください");
  const found: string[] = [];
  const figure = new Set<number>();
  const gone = new Set<string>();
  // 見出しや節を囲む要素があっても、次の h2 までを「要点」の節とする。
  const end = sections[sections.indexOf(digest) + 1];
  const after = (from: Element, to: Element) => Boolean(from.compareDocumentPosition(to) & Node.DOCUMENT_POSITION_FOLLOWING);
  const inside = (selector: string) => [...document.querySelectorAll(selector)].filter((element) => after(digest, element) && (!end || after(element, end)));
  found.push(...inside(".level > b").map(text));
  for (const mark of inside("em")) if (/^\d+$/.test(text(mark))) figure.add(Number(text(mark)));
  for (const name of inside(".level > b").filter((name) => text(name) === "検査")) {
    const copy = name.parentElement!.cloneNode(true) as Element;
    // 名前の横に付けた番号は、名前に入れない。
    for (const mark of copy.querySelectorAll("em")) if (/^\d+$/.test(text(mark))) mark.remove();
    for (const red of copy.querySelectorAll(".gone, .gone *")) if (text(red)) gone.add(text(red));
  }
  // 検査とその設定だけを変えた PR では、検査の段だけでよい。
  if (found.join() !== "検査" && found.join() !== levels.join()) {
    errors.push(`id が digest の節の図に、${quote(levels)}の段を、この順に、省かずに置いてください（いまは${quote(found) || "ない"}）。検査とその設定だけを変えた PR では「検査」だけにします`);
  }
  return { errors, figure: [...figure].sort((a, b) => a - b), gone: [...gone] };
}

/** 結合の判定に、残す理由か直す PR があるか。fixes は「直す PR」の番号。 */
export function checkCoupling() {
  const errors: string[] = [];
  const fixes = new Set<string>();
  for (const item of document.querySelectorAll(".verdicts > li")) {
    // 直す前と後を並べた判定は、最後の行がいまの判定になる。
    const last = [...item.querySelectorAll(".verdict")].at(-1);
    const verdict = last?.textContent?.split("→").at(-1)?.trim();
    const name = item.querySelector("b")?.textContent?.trim() ?? "";
    // 読めない判定を、問題なしとみなさない。
    if (!last || !/^(問題なし|要注意|様子見)/.test(verdict ?? "")) {
      errors.push(`結合「${name}」の判定を読めません（いまは「${last?.textContent?.trim() ?? ""}」）。class が verdict の要素に、「強い・遠い・よく変わる → 要注意」のように、→ の後ろに「問題なし」「様子見」「要注意」のどれかを書いてください`);
      continue;
    }
    if (verdict!.startsWith("問題なし")) continue;
    const range = document.createRange();
    range.selectNodeContents(item);
    range.setStartAfter(last);
    const text = range.toString();
    const outcomes = [...text.matchAll(/(直す PR|弱められない|作りすぎ)：/g)];
    if (outcomes.length === 1) {
      const [label] = outcomes;
      const value = text.slice(label.index + label[0].length).split(/備え：|弱い形：/, 1)[0].trim();
      if (label[1] === "直す PR") {
        const number = /^#([1-9]\d*)\b/.exec(value)?.[1];
        if (number) {
          fixes.add(number);
          continue;
        }
      } else if (value) continue;
    }
    errors.push(`結合「${name}」が${verdict}のままです。この PR で弱い形に直してください。` +
      "一緒に直せないなら、上に積む PR か main から出す PR で直し、「直す PR：#番号」と書いてください。" +
      "弱い形がどれも使えないなら「弱められない：」、弱くするために足すものをほかで使わないなら「作りすぎ：」と理由を書きます。" +
      "書くのは、どれか 1 つです");
  }
  return { errors, fixes: [...fixes] };
}

/** ページの横幅と、SVG の文字のはみ出し。 */
export function overflows(): string[] {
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

/** 結合の図の線が、依存の一覧と合っているか。一覧がなければ、照らし合わせる線があることだけを違反にする。 */
export function checkMap(edges: { from: string; to: string; change: string }[] | null): string[] {
  const marked = [...document.querySelectorAll("svg :is([data-from], [data-to], [data-change])")];
  if (!edges) {
    return marked.length || document.querySelector("svg[data-deps-map]")
      ? ["結合の図の線を依存の一覧と照らし合わせるため、--deps <変更前> <変更後> を付けて、もう一度調べてください"] : [];
  }
  const key = (from: string, to: string) => JSON.stringify([from, to]);
  const expected = new Map(edges.map((edge) => [key(edge.from, edge.to), edge.change]));
  const drawn = new Set<string>();
  const errors: string[] = [];
  // 長さのある線でも、透明なら見えない。色の書き方によらないよう、ブラウザーに 1 点を塗らせて調べる。
  const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function painted(line: SVGGeometryElement): boolean {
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
    // 1 本にまとめた線には、まとめたファイルを改行で区切って書く。
    const froms = (line.getAttribute("data-from") ?? "").split("\n").map((from) => from.trim()).filter(Boolean);
    const to = line.getAttribute("data-to");
    const change = line.getAttribute("data-change");
    const name = `${froms.join("、") || "?"} → ${to ?? "?"}`;
    if (!(line instanceof SVGGeometryElement) || !line.ownerSVGElement?.hasAttribute("data-deps-map") ||
        !line.matches("line, path, polyline") || !line.getClientRects().length ||
        getComputedStyle(line).visibility !== "visible" || line.getTotalLength() === 0 || !painted(line)) {
      errors.push(`${name}（svg[data-deps-map] の中の、色と太さのある見える線に付けてください）`);
      continue;
    }
    if (!froms.length || !to || !change) {
      errors.push(`${name}（data-from、data-to、data-change をすべて付けてください）`);
      continue;
    }
    for (const from of froms) {
      const id = key(from, to);
      const wanted = expected.get(id);
      if (!wanted) errors.push(`${from} → ${to}（依存の一覧にない線です）`);
      else if (wanted !== change) errors.push(`${from} → ${to}（一覧では ${wanted} ですが、図の data-change は ${change} です）`);
      if (drawn.has(id)) errors.push(`${from} → ${to}（同じ線が 2 本あります）`);
      drawn.add(id);
    }
  }
  for (const { from, to, change } of edges) {
    if (change !== "unchanged" && !drawn.has(key(from, to))) errors.push(`${from} → ${to}（一覧では ${change} ですが、図に線がありません）`);
  }
  return errors.map((error) => `結合の図: ${error}`);
}
