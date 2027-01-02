import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withCheckPage } from "../../modules/external/check-browser.ts";
import { generate } from "./dashboard.ts";
import { burnupFixture, burnupTime, capabilityFixture, december26, decemberFixture, fixture, mapFixture, now } from "./fixture.ts";
import { axis, burnupChecks, capabilityChecks, compactRows, keyboard, readability, tableLines } from "./checks.browser.ts";

await withCheckPage(async page => {
  const dir = process.argv[2] ?? mkdtempSync(join(tmpdir(), "whyline-dashboard-"));
  generate(dir, fixture().api, now);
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
    const first = (await page.locator('[data-stage="M1"]').boundingBox())!;
    assert.ok(first.y + first.height <= 844, "最初の画面で管理者の対応待ちに続いて M1 が読めません");
    await page.locator("#streams > summary").click();
    await page.locator(".lanes").evaluate(el => el.scrollIntoView());
    const lanes = (await page.locator(".lanes").boundingBox())!;
    assert.ok(lanes.y + lanes.height <= 844);
    await page.locator("details.deep").filter({ has: page.locator("#changes") }).locator(":scope > summary").click();
    for (const row of await page.locator("#changes summary").all()) {
      assert.ok((await row.boundingBox())!.height < 110, "変化欄の見出しが縦に崩れています");
    }
    await page.locator('[data-slice="S1"] summary').click();
    assert.equal(await page.locator('[data-slice="S1"] li:visible').count(), 4);
    assert.ok(await page.locator('[data-slice="S1"] a[href$="/pull/101"]').isVisible());
    await page.screenshot({ path: join(dir, `dashboard-${width}.png`), fullPage: true });
    await page.locator("details.deep").filter({ has: page.locator("#tree") }).locator(":scope > summary").click();
    const counts: Record<string, number> = { bottleneck: 5, ready: 5, path: 10, later: 5, cycle: 2, all: 26 };
    for (const [key, count] of Object.entries(counts)) {
      await page.locator(`#tree input[value="${key}"] + span`).click();
      assert.equal(await page.locator("#tree li:visible").count(), count, key);
      await measure();
    }
    await page.evaluate(() => { for (const el of document.querySelectorAll("details")) el.open = true; });
    const expanded = await measure();
    console.log(`${width}px　初期 ${initial}px　全行展開 ${expanded}px　絞り込み ${Object.keys(counts).length} 種で横はみ出しなし`);
  }
  const example = join(dir, "december26");
  generate(example, decemberFixture().api, december26);
  for (const width of [390, 1100]) {
    await page.setViewportSize({ width, height: 844 });
    await page.setContent(readFileSync(join(example, "index.html"), "utf8"));
    await page.evaluate(() => document.fonts.ready);
    await measure();
    assert.deepEqual(await page.locator("#requests li:visible a").evaluateAll(links => links.map(a => a.getAttribute("href")!.split("/").at(-1))), ["189", "194"]);
    for (const row of await page.locator(".places summary").all()) await row.click();
    assert.deepEqual(await page.locator(".places li:visible a").evaluateAll(links => links.map(a => a.getAttribute("href")!.split("/").at(-1))), ["188", "103", "195"]);
    await page.locator("#streams > summary").click();
    assert.equal(await page.locator('.lane a[href$="/issues/40"]').count(), 0);
    const draft = page.locator(".places li").filter({ has: page.locator('a[href$="/pull/103"]') });
    assert.ok(await draft.isVisible());
    assert.match(await draft.innerText(), /準備中（下書きを外せる、最終更新日 2026-12-20 JST）/);
    await page.locator('[data-slice="S6"] summary').click();
    assert.match(await page.locator('[data-slice="S6"] li').innerText(), /作業中.*#40[^]*PR #195[^]*不足/);
    await page.locator("details.deep").filter({ has: page.locator("#tree") }).locator(":scope > summary").click();
    assert.match(await page.locator('#tree [data-issue="40"]').innerText(), /作業中/);
    await measure();
    await page.screenshot({ path: join(example, `dashboard-${width}.png`), fullPage: true });
    console.log(`${width}px　12/26 の管理者の対応待ち #189・#194、作業中 #40、準備中の下書き #103 を確認`);
  }
  const map = join(dir, "map");
  const f = mapFixture();
  f.pulls[0].body += "\n- 先に入れる PR：#102（手順を先に変える）";
  generate(map, f.api, now, f.project);
  const htmlMap = readFileSync(join(map, "index.html"), "utf8");
  const unavailable = join(map, "unavailable");
  generate(unavailable, (method, path, input) => {
    if (path.includes("/check-runs?")) throw new Error("検査結果を取得できません");
    return f.api(method, path, input);
  }, now, f.project);
  const withoutCheck = readFileSync(join(unavailable, "index.html"), "utf8");
  for (const width of [390, 1100, 360]) {
    await page.setViewportSize({ width, height: 844 });
    const backgrounds = new Set<string>();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.setContent(htmlMap);
      await page.evaluate(() => { window.scrollTo(0, 0); return document.fonts.ready; });
      backgrounds.add(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor));
      const initial = await measure();
      const layout = () => width === 1100 ? axis(page.locator(".rm-track")) : compactRows(page);
      const [left, right] = await layout();
      if (width === 1100) assert.deepEqual([left, right], [263, 808]);
      const guide = width === 1100
        ? "数字は「確かめ済みの要件（REQ） / 全部の要件」、青はその割合です。人が確かめた要件も含めます。棒は先に終える目的ほど左にあり、M1 の赤い縦線は今日です。"
        : "数字と棒は「確かめ済みの要件（REQ） / 全部の要件」です。人が確かめた要件も含めます。";
      assert.equal(await page.locator(".guide").innerText(), guide + "M1.5〜M6 の期日は未定です。");
      const visible = page.locator("#requests li:visible");
      assert.deepEqual(await visible.locator("> a").evaluateAll(links => links.map(a => a.getAttribute("href")!.split("/").at(-1))), ["102", "60", "63"]);
      const closed = await page.evaluate(readability);
      assert.deepEqual(closed.sizes, ["11px", "12px", "13px", "16px", "20px"]);
      await page.screenshot({ path: join(map, `${colorScheme}-${width}.png`), fullPage: true });
      assert.equal(await page.locator("#requests li:visible").count(), 3);
      assert.equal(await page.locator(".rm-drawer:visible, .deep[open], #premises[open]").count(), 0);
      assert.equal(await page.locator('[data-stage="M4"] summary').count(), 0);
      const waiting = page.locator(".places details").filter({ hasText: "ほかの作業待ち" });
      await keyboard(page, waiting.locator("summary"), waiting.locator("li"));
      const rest = page.locator('[data-stage="M1"] .rm-rest');
      await keyboard(page, rest.locator("summary"), rest.locator("li").first());
      const m2 = page.locator('[data-stage="M2"]');
      await keyboard(page, m2.locator(".rm-top"), m2.locator(".rm-drawer"));
      await page.keyboard.press("Enter");
      assert.equal(await m2.locator("li:visible").count(), 1);
      await keyboard(page, m2.locator(".closed summary"), m2.locator(".closed li"));
      await measure();
      await layout();
      await keyboard(page, page.locator("#streams > summary"), page.locator(".lanes"));
      await keyboard(page, page.locator("#premises summary"), page.locator("#premises p").first());
      await page.evaluate(() => { for (const el of document.querySelectorAll("details")) el.open = true; });
      const expanded = await measure();
      assert.deepEqual(await layout(), [left, right]);
      if (width === 390) await tableLines(page);
      assert.equal(await page.locator('.rm-drawer a[href$="/issues/67"]').innerText(), "#67 例の 項目 と <input> と <em>文字</em>");
      assert.equal(await page.locator(".first code").first().innerText(), "check");
      assert.equal(await page.locator("#requests li:visible").count(), 5);
      assert.equal(await page.locator("#requests .why code:visible").innerText(), "status");
      assert.equal(await m2.locator("li:visible").count(), 2);
      const opened = await page.evaluate(readability);
      assert.deepEqual(opened.sizes, closed.sizes);
      assert.ok(opened.minimumCode !== null, "コードの文字色を検査できません");
      const bars = width === 1100 ? "7 行の軸" : "M1 の棒（M1.5〜M6 は 1 段）";
      console.log(`${colorScheme} ${width}px　初期 ${initial}px　全展開 ${expanded}px　${bars} ${left}〜${right}px　` +
        `文字と背景の最小比 ${closed.minimum.toFixed(2)} / ${opened.minimum.toFixed(2)}（全展開 ${opened.pairs} 組、code ${opened.minimumCode.toFixed(2)}）　` +
        "文字 5 段階　Tab・Enter・Space とフォーカス保持を確認");
    }
    assert.equal(backgrounds.size, 2, "明暗を切り替えても背景が変わりません");
    const counts = page.locator(".rm-req");
    const fractions = await counts.allInnerTexts();
    const guide = await page.locator(".guide").innerText();
    assert.match(await page.locator(".top-strip").innerText(), /main check 成功/);
    await page.setContent(withoutCheck);
    assert.match(await page.locator(".top-strip").innerText(), /main check 取得不可/);
    assert.deepEqual(await counts.allInnerTexts(), fractions);
    const unconfirmed = await page.locator(".guide").innerText();
    assert.equal(unconfirmed, guide.replace("確かめ済みの要件（REQ）", "人が確かめた要件と、テストか規則がある要件")
      .replace("人が確かめた要件も含めます。", "テストと規則の合否だけが未確認です。"));
    await measure();
    console.log(`${width}px　main check 成功 → 取得不可　7 行の分数は同じ（M1 は ${fractions[0]}）　${unconfirmed}`);
  }
  // M1 が終わったあと。期日の前とあとで、行の形も文字も変わらない。
  const finished = mapFixture();
  finished.project.goalStatus = { ...finished.project.goalStatus, "GOAL-9bj3": "done" };
  const done = join(dir, "done");
  for (const width of [360, 390, 1100]) for (const colorScheme of ["light", "dark"] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme });
    const rows = new Set<string>();
    for (const at of [now, Date.parse("2027-02-01T03:00Z")]) {
      generate(done, finished.api, at, finished.project);
      await page.setContent(readFileSync(join(done, "index.html"), "utf8"));
      await page.evaluate(() => document.fonts.ready);
      await measure();
      if (width === 1100) await axis(page.locator(".rm-track"));
      else await compactRows(page);
      await page.evaluate(readability);
      rows.add(await page.locator('[data-stage="M1"] .rm-top').innerText());
    }
    assert.equal(rows.size, 1);
    assert.match([...rows][0], /完了/);
    assert.equal(await page.locator(".rm-now").count(), 0);
    await page.screenshot({ path: join(done, `${colorScheme}-${width}.png`), fullPage: true });
  }
  console.log("M1 が終わった例　360・390・1100px で「完了」を表示し、期日の前とあとで同じ");
  const capabilities = join(dir, "capabilities");
  const exampleMap = capabilityFixture();
  for (const status of ["成功", "失敗"] as const) {
    exampleMap.checkRun.conclusion = status === "成功" ? "success" : "failure";
    const output = status === "成功" ? capabilities : join(capabilities, "failure");
    generate(output, exampleMap.api, now, exampleMap.project);
    for (const width of [390, 1100]) {
      await page.setViewportSize({ width, height: 844 });
      await page.setContent(readFileSync(join(output, "index.html"), "utf8"));
      await page.evaluate(() => document.fonts.ready);
      await measure();
      await capabilityChecks(page, status);
      await measure();
      await page.evaluate(readability);
    }
  }
  for (const hasIssues of [true, false]) {
    const example = burnupFixture();
    if (!hasIssues) {
      example.checkRun.conclusion = "failure";
      for (const issue of example.issues) if (issue.milestone?.number === 1) issue.milestone = null;
    }
    const output = join(dir, "burnup", hasIssues ? "issues" : "empty");
    generate(output, example.api, burnupTime, example.project);
    const content = readFileSync(join(output, "index.html"), "utf8");
    for (const width of [360, 1200]) for (const colorScheme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme });
      await page.setContent(content);
      await page.evaluate(() => document.fonts.ready);
      await measure();
      await burnupChecks(page, hasIssues);
      await measure();
      await page.locator(".rm-item .burnup").screenshot({ path: join(output, `${colorScheme}-${width}.png`) });
      console.log(`${colorScheme} ${width}px　Issue ${hasIssues ? "あり" : "なし"}　要件の推移を開閉、文字の重なり・横はみ出しなし`);
    }
  }
  console.log(`確認用ページと画面の保存先 ${dir}`);
}).catch(error => {
  console.error("ロードマップを検査できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = error instanceof assert.AssertionError ? 1 : 2;
});
