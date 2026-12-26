import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

// 最初のコントロールまで実際に Tab で移動し、フォーカスを移さずに開く・閉じる両方を確認する。
export async function keyboard(page: Page, control: Locator, content: Locator) {
  const focused = () => control.evaluate(el => el === document.activeElement);
  const limit = await page.locator("a,summary,button,input,[tabindex]").count();
  for (let i = 0; i <= limit && !await focused(); i++) await page.keyboard.press("Tab");
  assert.ok(await focused(), "Tab で操作にたどり着けません");
  assert.ok(await control.evaluate(el => el.matches(":focus-visible")), "フォーカスを確認できません");
  assert.equal(await content.isVisible(), false);
  for (const key of ["Enter", "Space"]) {
    await page.keyboard.press(key);
    assert.ok(await focused(), key + " の後でフォーカスが移動しました");
    assert.equal(await content.isVisible(), key === "Enter");
  }
}

// 棒の長さや開始点ではなく、描画できる領域の両端を比較する。
export async function axis(tracks: Locator) {
  const boxes = await tracks.evaluateAll(els => els.map(el => {
    const { left, right } = el.getBoundingClientRect();
    return [left, right];
  }));
  assert.equal(boxes.length, 6);
  for (const [left, right] of boxes) {
    assert.ok(left < right, "棒の描画領域が空です");
    assert.ok(Math.abs(left - boxes[0][0]) < .5 && Math.abs(right - boxes[0][1]) < .5,
      "6 行の軸が違います " + JSON.stringify(boxes));
  }
  return boxes[0];
}

// 固定例では M1 が進行中、M2〜M6 は planned。表示された分数と実際に塗られた幅を比べる。
export async function compactRows(page: Page) {
  const [first, ...planned] = await page.locator(".rm-top").evaluateAll(rows => rows.map(row => {
    const rect = (selector: string) => row.querySelector(selector)!.getBoundingClientRect();
    const sideBySide = (a: DOMRect, b: DOMRect) =>
      a.right <= b.left && Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < 1;
    const style = getComputedStyle(row);
    const box = row.getBoundingClientRect();
    const name = rect(".rm-name"), count = rect(".rm-req"), button = rect(".rm-iss-btn,.rm-zero");
    const due = row.querySelector(".rm-due")?.getBoundingClientRect();
    const track = rect(".rm-track"), bar = rect(".rm-bar"), fill = rect(".rm-fill");
    const [tested, total] = row.querySelector(".rm-req")!.textContent!.match(/\d+/g)!.map(Number);
    return {
      left: box.left + parseFloat(style.paddingLeft), right: box.right - parseFloat(style.paddingRight),
      track: [track.left, track.right], bar: [bar.left, bar.right], fill: fill.width,
      expected: track.width * tested / total,
      nameAndCount: sideBySide(name, count), countAndButton: sideBySide(count, button),
      stacked: name.bottom <= track.top && track.bottom <= button.top && due && sideBySide(due, button),
      nameLines: Math.round(name.height / parseFloat(getComputedStyle(row.querySelector(".rm-name")!).lineHeight)),
    };
  }));
  assert.deepEqual(first.track, [first.left, first.right], "M1 の棒が行の幅いっぱいに広がっていません");
  assert.deepEqual(first.bar, first.track, "M1 の棒に目的の順番が残っています");
  assert.ok(Math.abs(first.fill - first.expected) < .5, `M1 の塗り幅 ${first.fill}px（期待値 ${first.expected}px）`);
  assert.ok(first.nameAndCount && first.stacked, "M1 の名前と数、棒、期日とボタンが 3 段に分かれていません");
  assert.equal(await page.locator(".rm-now:visible").count(), 0);
  assert.equal(planned.length, 5);
  for (const [i, row] of planned.entries()) {
    assert.deepEqual(row.track, [0, 0], `M${i + 2} に棒が残っています`);
    assert.ok(row.nameAndCount && row.countAndButton, `M${i + 2} の名前、数、Issue が同じ段にありません`);
    if (page.viewportSize()!.width === 390) assert.equal(row.nameLines, 1, `M${i + 2} の名前が折り返しています`);
  }
  assert.match(await page.locator('[data-stage="M2"] .rm-iss-btn').innerText(), /^Issue 1\s*▶$/);
  return first.track;
}

export async function tableLines(page: Page) {
  const lines = (selector: string, spacing = "") => page.locator(selector).evaluateAll((cells, spacing) => cells.map(cell => {
    const style = (cell as HTMLElement).style;
    if (spacing) style.letterSpacing = spacing;
    const range = document.createRange();
    range.selectNodeContents(cell);
    const count = new Set([...range.getClientRects()].filter(r => r.width).map(r => r.top)).size;
    if (spacing) style.removeProperty("letter-spacing");
    return count;
  }), spacing);
  assert.deepEqual(await lines("#weeks thead th"), [1, 2, 2, 2, 2], "週ごとの表の見出しが 2 行を超えています");
  assert.equal(await page.locator("#weeks thead th:last-child").innerText(), "種の Issue\nマージ済み");
  const numbers = "#slices summary .muted";
  assert.deepEqual(await lines(numbers), Array(9).fill(1), "親 Issue の番号が折り返しています");
  // 文字幅の狭いフォントでは旧 2em の列でも収まるため、字間を広げた場合も確かめる。
  assert.deepEqual(await lines(numbers, ".12em"), Array(9).fill(1), "字間を広げると親 Issue の番号が折り返します");
}

// 各文字の親から背景をたどる。開いた一覧、詳細や summary の開閉記号も検査する。
export function readability() {
  function luminance(color: string) {
    const channels = color.match(/[\d.]+/g)?.map(Number);
    if (!channels || channels.length !== 3) throw new Error(`不透明な RGB 色が必要です: ${color}`);
    const [r, g, b] = channels.map(n => n / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
    return .2126 * r + .7152 * g + .0722 * b;
  }
  const sizes = new Set<string>();
  const ratios = new Map<string, number>();
  const codePairs = new Set<string>();
  const check = (element: Element, text: string, pseudo?: string) => {
    const style = getComputedStyle(element, pseudo);
    if (style.visibility !== "visible" || style.display === "none" || style.opacity === "0") return;
    sizes.add(style.fontSize);
    let background = style.backgroundColor;
    let parent: Element | null = pseudo ? element : element.parentElement;
    while (parent && background === "rgba(0, 0, 0, 0)") {
      background = getComputedStyle(parent).backgroundColor;
      parent = parent.parentElement;
    }
    const pair = `${style.color} / ${background}`;
    if (element.matches("code")) codePairs.add(pair);
    if (ratios.has(pair)) return;
    const a = luminance(style.color), b = luminance(background);
    const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    if (ratio < 4.5) throw new Error(`「${text.slice(0, 35)}」のコントラスト ${ratio}（${pair}）`);
    ratios.set(pair, ratio);
  };
  for (const element of document.body.querySelectorAll("*")) {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) check(element, node.textContent.trim());
    }
    for (const pseudo of ["::before", "::after"]) {
      const content = getComputedStyle(element, pseudo).content;
      if (!["none", "normal", '""'].includes(content)) check(element, content, pseudo);
    }
  }
  if (!ratios.size) throw new Error("表示された文字がありません");
  const minimumCode = codePairs.size ? Math.min(...[...codePairs].map(pair => ratios.get(pair)!)) : null;
  return { minimum: Math.min(...ratios.values()), minimumCode, pairs: ratios.size, sizes: [...sizes].sort() };
}
