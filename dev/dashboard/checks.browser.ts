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
  assert.equal(boxes.length, 7);
  for (const [left, right] of boxes) {
    assert.ok(left < right, "棒の描画領域が空です");
    assert.ok(Math.abs(left - boxes[0][0]) < .5 && Math.abs(right - boxes[0][1]) < .5,
      "7 行の軸が違います " + JSON.stringify(boxes));
  }
  return boxes[0];
}

// 固定例では M1 が進行中、M1.5〜M6 は planned。表示された分数と実際に塗られた幅を比べる。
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
    const [counted, total] = row.querySelector(".rm-req")!.textContent!.match(/\d+/g)!.map(Number);
    return {
      left: box.left + parseFloat(style.paddingLeft), right: box.right - parseFloat(style.paddingRight),
      track: [track.left, track.right], bar: [bar.left, bar.right], fill: fill.width,
      expected: track.width * counted / total,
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
  assert.equal(planned.length, 6);
  const codes = await page.locator(".rm-code").allInnerTexts();
  for (const [i, row] of planned.entries()) {
    const code = codes[i + 1];
    assert.deepEqual(row.track, [0, 0], `${code} に棒が残っています`);
    assert.ok(row.nameAndCount && row.countAndButton, `${code} の名前、数、Issue が同じ段にありません`);
    if (page.viewportSize()!.width === 390) assert.equal(row.nameLines, 1, `${code} の名前が折り返しています`);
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

export async function burnupChecks(page: Page, hasIssues: boolean) {
  const m1 = page.locator('[data-stage="M1"]');
  const chart = m1.locator(".burnup");
  await keyboard(page, m1.locator(".rm-top"), chart);
  await m1.locator(".rm-iss-btn").click();
  assert.ok(await chart.isVisible());
  assert.equal(await m1.locator(".rm-drawer").isVisible(), hasIssues);
  const layout = await m1.evaluate(row => {
    const rect = (selector: string) => row.querySelector(selector)!.getBoundingClientRect();
    const bar = rect(".rm-track"), delta = rect(".rm-delta"), svg = rect(".burnup > svg");
    const labels = [...row.querySelectorAll("svg text")].map(el => ({ text: el.textContent, box: el.getBoundingClientRect() }));
    const errors: string[] = [];
    for (const name of ["total", "counted"]) {
      const line = [...row.querySelectorAll<SVGPolylineElement>("polyline." + name)].at(-1)!;
      const end = line.getPointAtLength(line.getTotalLength()).matrixTransform(line.getScreenCTM()!);
      const dot = [...row.querySelectorAll("circle." + name)].at(-1)!.getBoundingClientRect();
      if (Math.hypot(end.x - dot.x - dot.width / 2, end.y - dot.y - dot.height / 2) > .5) {
        errors.push(`最新の点と線の端がずれています ${name}`);
      }
    }
    for (const [i, { box, text }] of labels.entries()) {
      if (!box.width || box.left < svg.left || box.top < svg.top || box.right > svg.right || box.bottom > svg.bottom) {
        errors.push(`図の外に出た文字 ${text}`);
      }
      for (const other of labels.slice(0, i)) {
        const b = other.box;
        if (box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top) {
          errors.push(`文字の重なり ${text} と ${other.text}`);
        }
      }
    }
    return { errors, labels: labels.length, below: delta.top >= bar.bottom && delta.bottom <= svg.top };
  });
  assert.ok(layout.labels >= 8 && layout.below, "図の文字や棒の下の増減を確認できません");
  assert.deepEqual(layout.errors, []);
  assert.match(await chart.innerText(), /1 日分を読めませんでした/);
  await page.evaluate(readability);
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

// 固定例では whyline check の正常系に M1 が 2 件、M2 が 1 件ある。
export async function capabilityChecks(page: Page, status: "成功" | "失敗") {
  const map = page.locator("#capabilities");
  const scroller = map.locator(".cap-scroll");
  const totals = () => map.locator(".cap-count:visible").allInnerTexts();
  const check = map.locator("tr").filter({ hasText: "whyline check" }).locator("td").first().locator("a:visible");
  const detail = map.locator(".cap-detail:visible");
  const ids = () => detail.locator("li:visible b").allInnerTexts();
  const width = page.viewportSize()!.width;
  const m1 = page.locator('[data-stage="M1"]');
  const tested = status === "成功" ? "確かめ済み（テストか規則）" : "テストか規則あり・main の検査が失敗";
  const guide = await map.locator(".cap-guide").first().innerText();
  assert.ok(guide.includes("検査" + status));
  assert.equal(guide.includes("テストと規則の合否は未確認"), status === "失敗");
  assert.equal(await m1.locator(".rm-req").innerText(), "3 / 9 REQ");
  const bar = (await m1.locator(".rm-bar").boundingBox())!;
  const fill = (await m1.locator(".rm-fill").boundingBox())!;
  assert.ok(Math.abs(fill.width - bar.width * 3 / 9) < .5, "人が確かめた 1 件が棒に含まれていません");
  assert.deepEqual(await totals(), ["12", "2", "2", "3", "2", "1", "2"]);
  assert.equal(await check.textContent(), "3 件中 2 件 " + tested);
  assert.equal(await map.locator(".cap-empty:visible").count(), 0);
  const [outer, inner, moved, fixed] = await scroller.evaluate(el => {
    const left = () => el.querySelector("th")!.getBoundingClientRect().left;
    const before = left();
    el.scrollLeft = el.scrollWidth;
    return [el.clientWidth, el.scrollWidth, el.scrollLeft, left() - before];
  });
  assert.equal(inner > outer, width === 390, "地図の横スクロール");
  assert.equal(moved, inner - outer);
  assert.ok(Math.abs(fixed) < 1, "入口の列が見えません");
  await map.locator("tr").filter({ hasText: "whyline init" }).locator("td").last().locator("a:visible").click();
  assert.deepEqual(await ids(), ["REQ-w9qt"]);
  assert.match(await detail.locator("h3").innerText(), /whyline init ・ 性能・制約/);
  assert.ok(await detail.evaluate(el => el === document.activeElement));
  const first = (await detail.locator("li:visible").first().boundingBox())!;
  assert.ok(first.y >= 0 && first.y < page.viewportSize()!.height, "詳細まで移動しません");
  assert.equal(await page.evaluate(() => window.scrollX), 0);
  await detail.locator("a").click();
  assert.equal(await detail.count(), 0);
  await scroller.evaluate(el => { el.scrollLeft = 0; });
  await map.locator("tr").filter({ hasText: "割り当てなし" }).locator("a:visible").click();
  assert.deepEqual(await ids(), ["REQ-zzzz"]);
  assert.match(await detail.innerText(), /割り当てのない例 <script> & "引用"/);
  await detail.locator("a").click();

  await page.locator('[data-stage="M2"] .rm-name').click();
  assert.ok(await map.locator("#cap-M2").isChecked());
  assert.deepEqual(await totals(), ["1", "0", "0", "0", "0", "0", "1"]);
  assert.equal(await map.locator("tbody tr:visible").count(), 1);
  assert.equal(await check.innerText(), "1 件 未実装");
  await check.focus();
  await page.keyboard.press("Enter");
  assert.deepEqual(await ids(), ["REQ-26ed"]);
  await map.locator("#cap-tested + span").click();
  assert.ok(await map.locator(".cap-none").isVisible());
  assert.equal(await detail.count(), 0);
  assert.equal(await map.locator(".cap-cell:visible").count(), 0);
  await m1.locator(".rm-req").click();
  assert.deepEqual(await totals(), ["9", "2", "2", "2", "2", "1", "0"]);
  assert.equal(await check.textContent(), "2 件 " + tested);
  await check.click();
  assert.deepEqual(await ids(), ["SPEC-2cmn", "REQ-mmw4"]);
  assert.deepEqual(await detail.locator(".badge:visible").allInnerTexts(), [tested, tested]);
  assert.equal(await detail.locator("code:visible").count(), 3);
  const files = detail.locator("li:visible").first().locator("code");
  assert.deepEqual(await files.allInnerTexts(), ["acceptance/SPEC-2cmn.mixed-change.test.ts", "rules/SPEC-2cmn.mixed-change.rq"]);
  if (width === 390) {
    const [test, rule] = await files.evaluateAll(items => items.map(el => el.getBoundingClientRect().top));
    assert.ok(rule > test, "2 個目のファイル名が途中で折り返されています");
  }
  await detail.locator("a").click();
  await map.locator("#cap-confirmed + span").click();
  const cell = map.locator(".cap-cell:visible");
  assert.equal(await cell.innerText(), "1 件 人が確かめた");
  await cell.click();
  assert.deepEqual(await ids(), ["REQ-bt3z"]);
  assert.match(await detail.innerText(), /GOAL-9bj3 の confirmed に記録/);
  await detail.locator("a").click();
  await map.locator("#cap-manual + span").click();
  assert.equal(await cell.innerText(), "2 件 手動確認");
  await cell.click();
  assert.deepEqual(await ids(), ["REQ-amv5", "REQ-vvf7"]);
  await detail.locator("a").click();
  await map.locator("#cap-pending + span").click();
  await map.locator("tr").filter({ hasText: "Hooks / CI / 規約" }).locator(".cap-cell:visible").click();
  assert.deepEqual(await ids(), ["REQ-qprx"]);
  assert.equal(await detail.locator(".badge:visible").innerText(), "実装待ち");
  await detail.locator("a").click();
  await map.locator("#cap-any + span").click();
  await page.locator('[data-stage="M4"] .rm-name').click();
  assert.equal(await map.locator(".cap-cell:visible").innerText(), "1 件 手動確認");
  // 点を含む M1.5 でも、絞り込みが効く。
  await page.locator('[data-stage="M1.5"] .rm-name').click();
  assert.deepEqual(await totals(), ["1", "0", "0", "0", "0", "0", "1"]);
  await map.locator(".cap-cell:visible").click();
  assert.deepEqual(await ids(), ["REQ-6v0f"]);
  await detail.locator("a").click();
  await map.locator("#cap-all + span").click();
  assert.deepEqual(await totals(), ["12", "2", "2", "3", "2", "1", "2"]);
  console.log(`${width}px　main 検査${status}　M1 3 / 9（人 1 件、テストか規則 2 件）　地図 ${inner}px / 枠 ${outer}px　目的・状態と両方の絞り込み、該当なし、割り当てなし、詳細への移動を確認`);
}
