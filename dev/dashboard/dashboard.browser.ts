import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withCheckPage } from "../check-browser.ts";
import { generate } from "./dashboard.ts";
import { december26, decemberFixture, earlier, fixture, now } from "./fixture.ts";
import { previous } from "./state.ts";

await withCheckPage(async page => {
  const dir = process.argv[2] ?? mkdtempSync(join(tmpdir(), "whyline-dashboard-"));
  generate(dir, fixture(true).api, earlier, null);
  const state = await previous(now, async () => new Response(readFileSync(join(dir, "state.json"), "utf8")));
  generate(dir, fixture().api, now, state);
  const html = readFileSync(join(dir, "index.html"), "utf8");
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
  const example = join(dir, "december26");
  generate(example, decemberFixture().api, december26, null);
  for (const width of [390, 1100]) {
    await page.setViewportSize({ width, height: 844 });
    await page.setContent(readFileSync(join(example, "index.html"), "utf8"));
    await page.evaluate(() => document.fonts.ready);
    await measure();
    assert.deepEqual(await page.locator("#requests li a").evaluateAll(links => links.map(a => a.getAttribute("href")!.split("/").at(-1))), ["194", "189"]);
    for (const lane of await page.locator(".lane").all()) await lane.locator("summary").first().click();
    assert.equal(await page.locator('.lane a[href$="/pull/195"]:visible').count(), 1);
    assert.equal(await page.locator('.lane a[href$="/issues/40"], .lane a[href$="/pull/103"]').count(), 0);
    await page.locator("summary").filter({ hasText: "止まっている下書き" }).click();
    assert.ok(await page.locator('a[href$="/pull/103"]').isVisible());
    assert.match(await page.locator('main > details.note[open]').innerText(), /最終更新日 2026-12-20 JST/);
    await page.locator('[data-slice="S6"] summary').click();
    assert.match(await page.locator('[data-slice="S6"] li').innerText(), /作業中.*#40[^]*PR #195[^]*不足/);
    assert.match(await page.locator('#tree [data-issue="40"]').innerText(), /作業中/);
    await measure();
    await page.screenshot({ path: join(example, `dashboard-${width}.png`), fullPage: true });
    console.log(`${width}px　12/26 の管理者の番 #194・#189、作業中 #40、止まっている下書き #103 を確認`);
  }
  console.log(`確認用ページと画面の保存先 ${dir}`);
}).catch(error => {
  console.error("ロードマップを検査できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = error instanceof assert.AssertionError ? 1 : 2;
});
