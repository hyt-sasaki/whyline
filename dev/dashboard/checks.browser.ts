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
  return { minimum: Math.min(...ratios.values()), pairs: ratios.size, sizes: [...sizes].sort() };
}
