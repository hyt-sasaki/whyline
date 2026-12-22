import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { generate } from "./dashboard.ts";
import { earlier, fixture, now } from "./dashboard-fixture.ts";
import { previous } from "./dashboard-state.ts";

// explainer:check と同じく、通信とページの JavaScript を止めた Chromium で実寸を測る。
const dir = process.argv[2] ?? mkdtempSync(join(tmpdir(), "whyline-dashboard-"));
generate(dir, fixture(true).api, earlier, null);
const state = await previous(now, async () => new Response(readFileSync(join(dir, "state.json"), "utf8")));
generate(dir, fixture().api, now, state);
const html = readFileSync(join(dir, "index.html"), "utf8");
const browser = await chromium.launch({ executablePath: process.env.EXPLAINER_CHROMIUM, chromiumSandbox: true });
try {
  const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block", acceptDownloads: false });
  await context.route("**/*", route => route.abort());
  const page = await context.newPage();
  async function measure() {
    const [screen, content] = await page.evaluate(() => [
      document.documentElement.clientWidth,
      Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    ]);
    assert.ok(content <= screen, `幅 ${screen}px で ${content}px にはみ出しました`);
    return content;
  }
  for (const width of [390, 1100]) {
    await page.setViewportSize({ width, height: 844 });
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    const initial = await measure();
    const lanes = (await page.locator(".lanes").boundingBox())!;
    assert.ok(lanes.y + lanes.height <= 844);
    for (const row of await page.locator("#changes summary").all()) {
      assert.ok((await row.boundingBox())!.height < 110, "変化欄の見出しが縦に崩れています");
    }
    await page.locator('[data-slice="S1"] summary').click();
    assert.equal(await page.locator('[data-slice="S1"] li:visible').count(), 4);
    assert.ok(await page.locator('[data-slice="S1"] a[href$="/pull/101"]').isVisible());
    await page.screenshot({ path: join(dir, `dashboard-${width}.png`), fullPage: true });
    const counts: Record<string, number> = { bottleneck: 5, ready: 5, path: 10, later: 5, cycle: 2, all: 26 };
    for (const [key, count] of Object.entries(counts)) {
      await page.locator(`input[value="${key}"] + span`).click();
      assert.equal(await page.locator("#tree li:visible").count(), count, key);
      await measure();
    }
    await page.evaluate(() => { for (const el of document.querySelectorAll("details")) el.open = true; });
    const expanded = await measure();
    console.log(`${width}px　初期 ${initial}px　全行展開 ${expanded}px　絞り込み ${Object.keys(counts).length} 種で横はみ出しなし`);
  }
  console.log(`確認用ページと画面の保存先 ${dir}`);
} finally {
  await browser.close();
}
