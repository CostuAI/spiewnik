import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce', isMobile: viewport.width < 700, hasTouch: viewport.width < 700 });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE_URL || 'http://127.0.0.1:5180');
    await page.waitForSelector('.section-heading[data-pinned]');
    assert.equal(await page.locator('.song-card').count(), 1359);
    assert.equal(await page.locator('.load-more,.section-tab,#sectionNavTop,#sectionNavBottom').count(), 0);
    async function check(expected) {
      await page.waitForFunction(states => [...document.querySelectorAll('.section-heading')].map(h => h.dataset.pinned).join(',') === states.join(','), expected);
      const rects = await page.locator('.section-heading').evaluateAll(headings => headings.map(h => { const r = h.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, width: r.width }; }));
      assert.equal(rects.length, 3);
      for (let i = 0; i < rects.length; i++) {
        assert.ok(rects[i].top >= 0 && rects[i].bottom <= viewport.height + 1, 'Każdy nagłówek w obrębie ekranu');
        assert.ok(rects[i].width <= viewport.width);
        if (i) assert.ok(rects[i].top >= rects[i - 1].bottom - 1, 'Nagłówki nie nachodzą na siebie');
      }
      assert.ok(Math.abs(rects.at(-1).bottom - viewport.height) < 1 || expected.at(-1) !== 'bottom', 'Dolny stos sięga krawędzi ekranu');
    }
    await page.evaluate(() => scrollTo(0, 1000));
    await check(['top', 'bottom', 'bottom']);
    await page.screenshot({ path: `test-results/headers-${viewport.width}-first.png` });
    await page.locator('#section-roxroth .section-heading').click();
    await page.waitForFunction(() => document.querySelector('#section-roxroth .section-heading').getBoundingClientRect().top < 300);
    await page.evaluate(() => scrollBy(0, 300));
    await check(['top', 'top', 'bottom']);
    await page.screenshot({ path: `test-results/headers-${viewport.width}-second.png` });
    await page.locator('#section-pielgrzyma .section-heading').click();
    await page.waitForFunction(() => document.querySelector('#section-pielgrzyma .section-heading').getBoundingClientRect().top < 400);
    await page.evaluate(() => scrollBy(0, 300));
    await check(['top', 'top', 'top']);
    await page.evaluate(() => scrollTo(0, 1000));
    await check(['top', 'bottom', 'bottom']);
    await page.locator('#q').fill('Jezus');
    await page.evaluate(() => scrollTo(0, 1000));
    await check(['top', 'bottom', 'bottom']);
    await page.locator('#q').fill('xyz_nieistniejace');
    assert.equal(await page.locator('.section-heading').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`OK ${viewport.width}: pełna lista, stos górny/dolny, przejścia, kliknięcia i wyszukiwanie.`);
  }
} finally { await browser.close(); }
