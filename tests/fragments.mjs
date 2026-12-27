// Test paska fragmentów, centrowania, przełącznika „ref”, akordów nad tekstem i dodawania plików .md w locie.
// Uruchamia własny serwer na tymczasowym katalogu śpiewników (nie dotyka produkcyjnego).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = 5191, base = `http://127.0.0.1:${port}`;
const dir = await mkdtemp(path.join(os.tmpdir(), 'spiewnik-books-'));
await cp(path.join(root, 'books'), dir, { recursive: true });

const lines = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix} wiersz numer ${i + 1} tej pieśni`);
const inlineLines = prefix => [`${prefix} || D G wiersz || e numer 1 tej pieśni`, ...lines(prefix, 8).slice(1)];
const chordLine = (prefix, n) => lines(prefix, n).flatMap(text => [`.D${' '.repeat(7)}A${' '.repeat(5)}e`, text]).join('\n');
const sample = `---
name: Nowy zbiór
priority: 0
subtitle: Test
---

## 1. Pieśń z akordami nad tekstem
autor: Jan Kowalski
nota: (test)

[V1]
${chordLine('Zwrotka pierwsza', 7)}

[V2]
${inlineLines('Zwrotka druga').join('\n')}

[C]
/ ${lines('Refren', 6)[0]}  || G D
${lines('Refren', 6)[1]} /x2  || G D
${lines('Refren', 6).slice(2).map((l, i) => l + (i === 0 ? ' (x3)' : '') + '  || G D').join('\n')}

[B]
/ Duchu Pana, /x2 Gołę||D bico nieskalana
Dzisiaj jest dzień, /x2 który dał nam Pan, /x2
Ala || G ma kota
To Bóg jest naszym boh||G aterem,
${lines('Bridge', 3).join('\n')}

[V3]
${lines('Zwrotka trzecia', 9).join('\n')}
`;
await writeFile(path.join(dir, 'nowy.md'), sample);

const server = spawn(process.execPath, ['server.mjs'], { cwd: root, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', BOOKS_DIR: dir }, stdio: 'ignore' });
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(base + '/health')).ok) break; } catch { /* serwer jeszcze startuje */ }
    if (i > 50) throw new Error('Serwer testowy nie wystartował');
    await new Promise(r => setTimeout(r, 100));
  }

  for (const [name, options] of [['komputer', { viewport: { width: 1280, height: 800 } }], ['telefon', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
    const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(base);
    await page.waitForSelector('.song-card');
    assert.equal(await page.locator('.section-heading h2').first().innerText(), 'Nowy zbiór', 'priorytet 0 stawia nowy plik na początku');
    assert.equal(await page.locator('.book-section').count(), 4);

    await page.goto(base + '/#nowy%3A1');
    await page.waitForSelector('#reader[open]');
    await page.waitForSelector('.song-section');
    assert.deepEqual(await page.locator('.stanza-heading').evaluateAll(els => els.map(e => e.textContent)), ['Zwrotka 1', 'Zwrotka 2', 'Refren', 'Bridge', 'Zwrotka 3']);
    assert.ok(await page.locator('.lyric-line.above .seg-chord').count() > 5, 'akordy nad tekstem');
    assert.equal((await page.locator('.lyric-line.above').first().locator('.seg-text').allTextContents()).join(''), 'Zwrotka pierwsza wiersz numer 1 tej pieśni', 'segmenty składają się w pełny wiersz');
    assert.deepEqual(await page.locator('.lyric-line.above').first().locator('.seg-chord').allTextContents(), ['D', 'A', 'e']);
    assert.ok(await page.locator('.chords').count() > 0, 'akordy po prawej');
    // powtórzenia: klamra z liczbą dla 2 wierszy refrenu, „×3” przy jednym wierszu, znaczniki niewidoczne w tekście
    assert.equal(await page.locator('.repeat-block').count(), 1);
    assert.equal(await page.locator('.repeat-block .lyric-line').count(), 2);
    assert.equal(await page.locator('.repeat-block .rep-bracket').innerText(), '×2');
    assert.equal(await page.locator('.rep-line').count(), 1);
    assert.equal(await page.locator('.rep-line').innerText(), '×3');
    const repText = await page.locator('#songBody').evaluate(el => [...el.querySelectorAll('.lyrics,.seg-text')].map(e => e.textContent).join('\n'));
    assert.ok(!/\/|\(x/.test(repText), 'ukośniki i (x3) nie są widoczne w tekście');
    const repGeo = await page.evaluate(() => {
      const block = document.querySelector('.repeat-block'), br = block.querySelector('.rep-bracket').getBoundingClientRect(), lines = [...block.querySelectorAll('.lyrics')].map(e => e.getBoundingClientRect());
      const one = document.querySelector('.rep-line').getBoundingClientRect(), oneText = document.querySelector('.rep-line').parentElement.querySelector('.lyrics').getBoundingClientRect();
      return { brRight: br.right, brTop: br.top, brBottom: br.bottom, textLeft: lines[0].left, firstTop: lines[0].top, lastBottom: lines[1].bottom, oneRight: one.right, oneTextLeft: oneText.left, oneLeft: one.left, vw: innerWidth, color: getComputedStyle(document.querySelector('.rep-line')).color, textColor: getComputedStyle(document.querySelector('.lyrics')).color };
    });
    assert.ok(repGeo.brRight <= repGeo.textLeft && repGeo.brTop >= repGeo.firstTop - 2 && repGeo.brBottom <= repGeo.lastBottom + 2, `klamra po lewej obejmuje wiersze ${JSON.stringify(repGeo)}`);
    assert.ok(repGeo.oneRight <= repGeo.oneTextLeft && repGeo.oneLeft >= 0, 'liczba powtórzeń wiersza po lewej, na ekranie');
    assert.notEqual(repGeo.color, repGeo.textColor, 'powtórzenia innym kolorem');
    const repSize = await page.evaluate(() => [getComputedStyle(document.querySelector('.rep-line')).fontSize, getComputedStyle(document.querySelector('.rep-bracket>span')).fontSize, getComputedStyle(document.querySelector('.lyrics')).fontSize]);
    assert.equal(new Set(repSize).size, 1, `powtórzenia wielkości tekstu pieśni ${repSize}`);
    // powtórzenie frazy w środku wiersza: | fraza | ×2, także przez segmenty z akordami
    const phrases = await page.evaluate(() => [...document.querySelectorAll('.lyric-line')].filter(l => l.querySelector('.rep-count')).map(l => ({
      text: [...l.querySelectorAll('.lyrics,.seg-text')].map(e => e.textContent).join(''),
      bars: l.querySelectorAll('.rep-bar').length,
      order: [...l.querySelectorAll('.rep-bar,.rep-count')].map(e => e.classList.contains('rep-count') ? e.textContent : e.classList[1])
    })));
    assert.deepEqual(phrases, [
      { text: 'Duchu Pana,×2 Gołębico nieskalana', bars: 2, order: ['start', 'end', '×2'] },
      { text: 'Dzisiaj jest dzień,×2 który dał nam Pan,×2', bars: 4, order: ['start', 'end', '×2', 'start', 'end', '×2'] }
    ]);
    const barGeo = await page.evaluate(() => {
      const line = [...document.querySelectorAll('.lyric-line')].find(l => l.textContent.startsWith('Dzisiaj'));
      const [s1, e1] = [...line.querySelectorAll('.rep-bar')].map(b => b.getBoundingClientRect());
      const range = document.createRange(); const node = line.querySelector('.lyrics').childNodes[1]; range.selectNodeContents(node); const t = range.getBoundingClientRect();
      return { s1: s1.left, e1: e1.left, tl: t.left, tr: t.right, h: s1.height };
    });
    assert.ok(barGeo.s1 <= barGeo.tl && barGeo.e1 >= barGeo.tr - 1 && barGeo.h > 8, `nawiasy obejmują frazę ${JSON.stringify(barGeo)}`);
    const shape = await page.evaluate(() => ['start', 'end'].map(k => { const st = getComputedStyle(document.querySelector('.rep-bar.' + k)); return [st.borderLeftWidth, st.borderRightWidth, st.borderTopWidth, st.borderBottomWidth].map(w => parseFloat(w) > 0 ? 1 : 0).join(''); }));
    assert.deepEqual(shape, ['1011', '0111'], 'fraza w nawiasach [ i ], nie w kreskach |');
    assert.equal(await page.locator('.song-note').innerText(), '(test)');
    assert.equal(await page.locator('#songAuthor').innerText(), 'Jan Kowalski', 'autor pod tytułem z zachowaniem wielkości liter');
    assert.equal(await page.locator('#songAuthor').evaluate(el => getComputedStyle(el).textTransform), 'none');
    const authorPos = await page.evaluate(() => {
      const h = document.getElementById('songTitle').getBoundingClientRect(), a = document.getElementById('songAuthor').getBoundingClientRect(), c = document.querySelector('.song-controls').getBoundingClientRect();
      return { titleBottom: h.bottom, authorTop: a.top, authorBottom: a.bottom, controlsTop: c.top };
    });
    assert.ok(authorPos.authorTop >= authorPos.titleBottom - 1 && authorPos.authorBottom <= authorPos.controlsTop + 1, 'autor jest pod tytułem, nad przyciskami');
    await page.locator('#chordToggle').click();
    assert.equal(await page.locator('.seg-chord').first().isVisible(), false, 'ukrywanie akordów obejmuje akordy nad tekstem');
    await page.locator('#chordToggle').click();
    assert.equal(await page.locator('.seg-chord').first().isVisible(), true);

    // akordy w środku wiersza: nad słowami, także kilka naraz i transpozycja
    const inlineLine = async () => page.locator('.lyric-line.above').evaluateAll(els => {
      const el = els.find(e => [...e.querySelectorAll('.seg-text')].map(s => s.textContent).join('') === 'Zwrotka druga wiersz numer 1 tej pieśni');
      return el ? { chords: [...el.querySelectorAll('.seg-chord')].map(c => c.textContent), text: [...el.querySelectorAll('.seg-text')].map(t => t.textContent) } : null;
    });
    assert.deepEqual(await inlineLine(), { chords: ['', 'D G', 'e'], text: ['Zwrotka druga ', 'wiersz ', 'numer 1 tej pieśni'] }, 'inline || stawia akordy nad właściwymi słowami');
    await page.locator('#transposeUp').click();
    assert.deepEqual((await inlineLine()).chords, ['', 'Dis Gis', 'f'], 'transpozycja akordów w środku wiersza');
    await page.locator('#transposeDown').click();
    assert.deepEqual((await inlineLine()).chords, ['', 'D G', 'e']);
    // cała linia (także tekst przed akordem) na tej samej wysokości
    const aligned = await page.locator('.lyric-line.above').evaluateAll(els => {
      const el = els.find(e => [...e.querySelectorAll('.seg-text')].map(t => t.textContent).join('') === 'Ala ma kota');
      return el ? [...el.querySelectorAll('.seg-text')].map(t => t.getBoundingClientRect().top) : null;
    });
    assert.ok(aligned && aligned.length === 2 && Math.abs(aligned[0] - aligned[1]) <= 0.5, `tekst przed i po akordzie wyrównany (${aligned})`);
    // akord w środku słowa (bez spacji przed ||): tekst bez sztucznej przerwy i na jednej wysokości
    const midword = await page.locator('.lyric-line.above').evaluateAll(els => {
      const el = els.find(e => [...e.querySelectorAll('.seg-text')].map(t => t.textContent).join('') === 'To Bóg jest naszym bohaterem,');
      if (!el) return null;
      const texts = [...el.querySelectorAll('.seg-text')];
      const rects = texts.map(t => { const r = t.getBoundingClientRect(); return { top: r.top, left: r.left, right: r.right }; });
      return { chords: [...el.querySelectorAll('.seg-chord')].map(c => c.textContent), texts: texts.map(t => t.textContent), rects };
    });
    assert.deepEqual(midword?.texts, ['To Bóg jest naszym boh', 'aterem,'], 'akord w środku słowa nie rozdziela go spacją');
    assert.deepEqual(midword?.chords, ['', 'G']);
    assert.ok(Math.abs(midword.rects[0].top - midword.rects[1].top) <= 0.5, 'środek słowa na tej samej wysokości co reszta wiersza');
    assert.ok(Math.abs(midword.rects[0].right - midword.rects[1].left) <= 0.5, `brak przerwy między „boh” i „aterem” (${midword.rects[0].right} vs ${midword.rects[1].left})`);

    const bar = await page.evaluate(() => { const b = document.getElementById('fragmentBar').getBoundingClientRect(), s = document.getElementById('readerScroll').getBoundingClientRect(); return { barTop: b.top, barBottom: b.bottom, scrollBottom: s.bottom, vh: innerHeight, height: b.height }; });
    assert.ok(bar.scrollBottom <= bar.barTop + 1, 'pasek nie zasłania treści');
    assert.ok(bar.barBottom <= bar.vh + 1 && bar.height >= 44, 'pasek mieści się na ekranie i ma wygodną wysokość');

    const label = () => page.locator('#fragLabel').innerText();
    const count = () => page.locator('#fragCount').innerText();
    // środek widocznego obszaru = środek między górą czytnika a górną krawędzią dolnego paska
    const centering = index => page.evaluate(i => {
      const scroller = document.getElementById('readerScroll'), box = scroller.getBoundingClientRect(), bar = document.getElementById('fragmentBar').getBoundingClientRect();
      const bottom = Math.min(box.bottom, bar.top), middle = (box.top + bottom) / 2;
      const el = document.querySelectorAll('.song-section')[i].getBoundingClientRect();
      return { diff: el.top + el.height / 2 - middle, scrollTop: scroller.scrollTop, tall: el.height > bottom - box.top - 32, topOffset: el.top - box.top };
    }, index);
    const assertCentered = async (index, what) => {
      await page.waitForTimeout(150);
      const c = await centering(index);
      assert.ok(Math.abs(c.diff) <= 2 || c.scrollTop === 0 || c.tall, `${what}: fragment ${index} nie jest na środku (różnica ${c.diff.toFixed(1)} px)`);
      return c;
    };

    assert.equal(await label(), 'Zwrotka 1'); assert.equal(await count(), '1/5');
    assert.equal(await page.locator('#fragPrev').isDisabled(), true);
    assert.equal(await page.locator('.song-section.jumped').count(), 0, 'bez skoku nic nie jest podświetlone');

    await page.locator('#fragNext').click();
    assert.equal(await label(), 'Zwrotka 2'); assert.equal(await count(), '2/5');
    await assertCentered(1, 'strzałka →');
    assert.equal(await page.locator('.song-section.jumped .stanza-heading').textContent(), 'Zwrotka 2', 'skok podświetla fragment');
    assert.equal(await page.locator('#fragPrev').isDisabled(), false);
    await page.locator('#fragNext').click();
    await assertCentered(2, 'kolejna strzałka →');
    assert.equal(await label(), 'Refren');
    await page.locator('#fragPrev').click();
    assert.equal(await label(), 'Zwrotka 2'); await assertCentered(1, 'strzałka ←');

    // „ref”: skok do pierwszego refrenu i powrót w to samo miejsce z podświetleniem fragmentu
    const before = await page.evaluate(() => document.getElementById('readerScroll').scrollTop);
    await page.locator('#refToggle').click();
    assert.equal(await page.locator('#refToggle').getAttribute('aria-pressed'), 'true');
    await assertCentered(2, 'ref');
    assert.equal(await page.locator('.song-section.jumped .stanza-heading').textContent(), 'Refren');
    assert.equal(await label(), 'Zwrotka 2', 'ref jest niezależny: pasek pokazuje fragment, do którego wrócimy');
    assert.equal(await count(), '2/5');
    await page.locator('#fragCurrent').click();
    assert.equal(await page.locator('#fragMenu button[aria-selected=true] .frag-item-label').innerText(), 'Zwrotka 2', 'menu przy ref zaznacza fragment powrotu');
    await page.locator('#fragCurrent').click();
    await page.locator('#refToggle').click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#refToggle').getAttribute('aria-pressed'), 'false');
    assert.ok(Math.abs((await page.evaluate(() => document.getElementById('readerScroll').scrollTop)) - before) <= 2, 'odkliknięcie wraca w poprzednie miejsce');
    assert.equal(await label(), 'Zwrotka 2', 'pasek wraca do fragmentu z zapamiętanej pozycji');
    assert.equal(await page.locator('.song-section.jumped .stanza-heading').textContent(), 'Zwrotka 2', 'powrót podświetla fragment z zapamiętanej pozycji');
    await assertCentered(1, 'powrót z ref');
    // strzałki przy włączonym ref liczą od fragmentu sprzed ref, tak jakby najpierw odkliknąć ref
    await page.locator('#refToggle').click();
    await page.locator('#fragPrev').click();
    assert.equal(await page.locator('#refToggle').getAttribute('aria-pressed'), 'false');
    assert.equal(await label(), 'Zwrotka 1', '← przy ref cofa od Zwrotki 2 (sprzed ref), nie od refrenu');
    await assertCentered(0, 'ref → ← od Zwrotki 2');
    await page.locator('#fragNext').click();
    assert.equal(await label(), 'Zwrotka 2');
    await page.locator('#refToggle').click();
    await page.locator('#fragNext').click();
    assert.equal(await page.locator('#refToggle').getAttribute('aria-pressed'), 'false');
    assert.equal(await label(), 'Refren', '→ przy ref idzie od Zwrotki 2 do refrenu, nie do Bridge');
    await assertCentered(2, 'ref → → od Zwrotki 2');
    await page.locator('#fragNext').click();
    await page.locator('#fragNext').click();
    assert.equal(await label(), 'Zwrotka 3');
    await page.locator('#refToggle').click();
    assert.equal(await label(), 'Zwrotka 3', 'przy ref pasek dalej pokazuje Zwrotkę 3');
    assert.equal(await page.locator('.song-section.jumped .stanza-heading').textContent(), 'Refren');
    assert.equal(await page.locator('#refToggle').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#fragNext').isDisabled(), true, '→ przy ref z ostatniego fragmentu jest nadal zablokowane');
    await page.locator('#fragPrev').click();
    assert.equal(await page.locator('#refToggle').getAttribute('aria-pressed'), 'false');
    assert.equal(await label(), 'Bridge', '← przy ref z ostatniego fragmentu cofa do przedostatniego');
    await assertCentered(3, 'ref ze Zwrotki 3 → ←');

    // menu wyboru fragmentu
    await page.locator('#fragCurrent').click();
    assert.equal(await page.locator('#fragMenu button').count(), 5);
    assert.equal(await page.locator('#fragMenu button[aria-selected=true] .frag-item-label').innerText(), await label());
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#fragMenu').isHidden(), true, 'Escape zamyka menu, nie czytnik');
    assert.equal(await page.locator('#reader[open]').count(), 1);
    await page.locator('#fragCurrent').click();
    await page.locator('#fragMenu button', { hasText: 'Bridge' }).click();
    assert.equal(await label(), 'Bridge'); await assertCentered(3, 'menu → Bridge');
    await page.locator('#fragCurrent').click();
    await page.locator('#fragMenu button').last().click();
    assert.equal(await label(), 'Zwrotka 3'); assert.equal(await page.locator('#fragNext').isDisabled(), true);
    await assertCentered(4, 'menu → ostatni fragment');

    // ręczne przewijanie zdejmuje podświetlenie i pasek zaczyna śledzić pozycję
    await page.locator('#readerScroll').hover();
    await page.mouse.wheel(0, -4000);
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.song-section.jumped').count(), 0, 'ręczne przewijanie zdejmuje podświetlenie');
    assert.equal(await label(), 'Zwrotka 1', 'pasek śledzi ręczne przewijanie');

    // nawigacja klawiszami po piosenkach nadal działa, a nowa pieśń zaczyna od pierwszego fragmentu
    await page.locator('#readerClose').click();
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`OK ${name}: pasek fragmentów, centrowanie, ref, menu, akordy nad tekstem.`);
  }

  // Edytor pieśni: okno hasła (w przeglądarce), surowy Markdown, podgląd, zapis i pamięć hasła do zamknięcia karty.
  {
    const { readFile } = await import('node:fs/promises');
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/#nowy%3A1');
    await page.waitForSelector('.song-section');
    await page.locator('#editSong').click();
    assert.equal(await page.locator('#passwordDialog[open]').count(), 1, 'link otwiera okno hasła w przeglądarce');
    await page.locator('#editorPassword').fill('zle-haslo');
    await page.locator('#passwordSubmit').click();
    await page.waitForSelector('#passwordError:not([hidden])');
    assert.match(await page.locator('#passwordError').innerText(), /Nieprawidłowe hasło/);
    assert.equal(await page.locator('#editorDialog[open]').count(), 0, 'błędne hasło nie otwiera edytora');
    const unauth = await fetch(base + '/api/editor/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'zle', book: 'nowy', number: '1' }) });
    assert.equal(unauth.status, 401, 'serwer też odrzuca błędne hasło');
    const unauthPreview = await fetch(base + '/api/editor/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'zle', markdown: '## 1. X' }) });
    assert.equal(unauthPreview.status, 401, 'podgląd też wymaga hasła');

    await page.locator('#editorPassword').fill('spiewaj');
    await page.locator('#editorPassword').press('Enter');
    await page.waitForSelector('#editorDialog[open]');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('spiewnik.editor-password')), 'spiewaj', 'hasło w sessionStorage');
    assert.equal(await page.evaluate(() => localStorage.getItem('spiewnik.editor-password')), null, 'hasła nie zapisujemy na stałe');
    const raw = await page.locator('#editorText').inputValue();
    assert.match(raw, /^## 1\. Pieśń z akordami nad tekstem/);
    assert.match(raw, /\[V1\]/); assert.match(raw, /^\[C\]/m); assert.match(raw, /^\.D/m); assert.match(raw, /\|\| G D/);
    assert.ok(!raw.includes('<div'), 'edytor pokazuje surowy Markdown bez formatowania');

    // podgląd sformatowany po prawej, na żywo
    await page.waitForFunction(() => document.querySelector('#editorPreview .preview-song-title')?.textContent.includes('Pieśń z akordami'));
    await page.waitForFunction(() => document.querySelector('#editorPreview .preview-author')?.innerText === 'Jan Kowalski');
    assert.equal(await page.locator('#editorPreview .preview-author').evaluate(el => getComputedStyle(el).textTransform), 'none');
    assert.ok(await page.locator('#editorPreview .stanza-heading').count() >= 5, 'podgląd ma fragmenty');
    assert.ok(await page.locator('#editorPreview .seg-chord').count() > 5, 'podgląd ma sformatowane akordy');
    assert.equal(await page.locator('#editorPreview').evaluate(el => el.textContent.includes('||')), false, 'podgląd bez surowych znaczników');
    const layout = await page.evaluate(() => {
      const a = document.getElementById('editorText').getBoundingClientRect(), b = document.querySelector('.editor-preview-wrap').getBoundingClientRect();
      return { aRight: a.right, bLeft: b.left, aTop: a.top, bTop: b.top, aWidth: a.width, bWidth: b.width };
    });
    assert.ok(layout.bLeft >= layout.aRight - 1 && Math.abs(layout.aTop - layout.bTop) <= 2, 'na komputerze kod i podgląd obok siebie');
    assert.ok(await page.locator('#viewPreview').isVisible() === false, 'przełącznik kod/podgląd tylko na telefonie');

    const edited = raw.replace('## 1. Pieśń z akordami nad tekstem', '## 1. Pieśń po edycji').replace('autor: Jan Kowalski', 'autor: Anna Nowak').replace('Zwrotka pierwsza wiersz numer 1', 'Nowa zwrotka pierwsza wiersz numer 1');
    await page.locator('#editorText').fill(edited);
    await page.waitForFunction(() => document.querySelector('#editorPreview .preview-song-title')?.textContent.includes('Pieśń po edycji'), null, { timeout: 5000 });
    await page.waitForFunction(() => document.querySelector('#editorPreview .preview-author')?.innerText === 'Anna Nowak', null, { timeout: 5000 });
    await page.waitForFunction(() => [...document.querySelectorAll('#editorPreview .seg-text')].map(e => e.textContent).join('').includes('Nowa zwrotka pierwsza'), null, { timeout: 5000 });
    await page.locator('#editorSave').click();
    await page.waitForSelector('#editorDialog', { state: 'hidden' });
    await page.waitForFunction(() => document.getElementById('readerLabel').textContent === '1. Pieśń po edycji');
    assert.equal(await page.locator('#songAuthor').innerText(), 'Anna Nowak');
    assert.equal((await page.locator('.song-article .lyric-line.above').first().locator('.seg-text').allTextContents()).join(''), 'Nowa zwrotka pierwsza wiersz numer 1 tej pieśni');
    const onDisk = await readFile(path.join(dir, 'nowy.md'), 'utf8');
    assert.match(onDisk, /## 1\. Pieśń po edycji/);
    assert.match(onDisk, /^autor: Anna Nowak$/m);
    assert.match(onDisk, /^name: Nowy zbiór/m, 'nagłówek pliku i reszta śpiewnika bez zmian');
    assert.match(onDisk, /\[B\]/); assert.match(onDisk, /\[V3\]/);

    // hasło pamiętane do zamknięcia karty: kolejne wejście i odświeżenie strony nie pytają ponownie
    await page.locator('#editSong').click();
    await page.waitForSelector('#editorDialog[open]');
    assert.equal(await page.locator('#passwordDialog[open]').count(), 0, 'drugie wejście bez pytania o hasło');
    await page.locator('#editorCancel').click();
    await page.reload();
    await page.waitForSelector('.song-section');
    await page.locator('#editSong').click();
    await page.waitForSelector('#editorDialog[open]');
    assert.equal(await page.locator('#passwordDialog[open]').count(), 0, 'po odświeżeniu karty hasło nadal pamiętane');

    // uszkodzony nagłówek (zmiana numeru) nie może nadpisać pliku
    await page.locator('#editorText').fill(edited.replace('## 1. Pieśń po edycji', '## 99. Zła zmiana'));
    await page.locator('#editorSave').click();
    await page.waitForSelector('#editorStatus.error:not([hidden])');
    assert.match(await page.locator('#editorStatus').innerText(), /numeru pieśni/);
    assert.equal(await page.locator('#editorDialog[open]').count(), 1);
    assert.match(await readFile(path.join(dir, 'nowy.md'), 'utf8'), /## 1\. Pieśń po edycji/);
    // podgląd przy błędnym Markdown pokazuje komunikat, nie wywala edytora
    await page.locator('#editorText').fill('bez nagłówka pieśni');
    await page.waitForFunction(() => document.querySelector('#editorPreview .preview-warning')?.textContent.length > 0, null, { timeout: 5000 });
    // dwukrokowe zamykanie bez zapisywania
    await page.locator('#editorCancel').click();
    assert.equal(await page.locator('#editorDialog[open]').count(), 1, 'niezapisane zmiany wymagają potwierdzenia');
    await page.locator('#editorCancel').click();
    assert.equal(await page.locator('#editorDialog[open]').count(), 0);
    assert.deepEqual(errors, []);

    // telefon: przełącznik Kod / Podgląd przy polu z instrukcjami; nowa karta znowu pyta o hasło
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const mobile = await mobileContext.newPage();
    const mobileErrors = []; mobile.on('pageerror', e => mobileErrors.push(e.message));
    await mobile.goto(base + '/#nowy%3A1');
    await mobile.waitForSelector('.song-section');
    await mobile.locator('#editSong').tap();
    assert.equal(await mobile.locator('#passwordDialog[open]').count(), 1, 'nowa karta pyta o hasło');
    await mobile.locator('#editorPassword').fill('spiewaj');
    await mobile.locator('#passwordSubmit').tap();
    await mobile.waitForSelector('#editorDialog[open]');
    await mobile.waitForFunction(() => document.querySelector('#editorPreview .preview-song-title'));
    assert.equal(await mobile.locator('#viewCode').isVisible(), true);
    assert.equal(await mobile.locator('#viewPreview').isVisible(), true);
    assert.equal(await mobile.locator('#editorText').isVisible(), true);
    assert.equal(await mobile.locator('.editor-preview-wrap').isVisible(), false, 'na telefonie domyślnie kod');
    const bar = await mobile.evaluate(() => { const h = document.querySelector('.editor-help').getBoundingClientRect(), t = document.querySelector('.editor-view-toggle').getBoundingClientRect(); return { helpTop: h.top, toggleTop: t.top, helpRight: h.right, toggleLeft: t.left }; });
    assert.ok(bar.toggleLeft >= bar.helpRight - 1 && Math.abs(bar.toggleTop - bar.helpTop) <= 12, 'przełącznik na górze obok pola z instrukcjami');
    await mobile.locator('#viewPreview').tap();
    assert.equal(await mobile.locator('.editor-preview-wrap').isVisible(), true, 'podgląd na telefonie');
    assert.equal(await mobile.locator('#editorText').isVisible(), false, 'kod ukryty w widoku podglądu');
    assert.ok(await mobile.locator('#editorPreview .song-section').count() >= 5);
    assert.equal(await mobile.locator('#viewPreview').getAttribute('aria-pressed'), 'true');
    await mobile.locator('#viewCode').tap();
    assert.equal(await mobile.locator('#editorText').isVisible(), true);
    assert.equal(await mobile.locator('.editor-preview-wrap').isVisible(), false);
    await mobile.locator('#editorCancel').tap();
    await mobile.locator('#editSong').tap();
    await mobile.waitForSelector('#editorDialog[open]');
    assert.equal(await mobile.locator('#passwordDialog[open]').count(), 0, 'ta sama karta pamięta hasło');
    await mobile.locator('#editorCancel').tap();
    assert.deepEqual(mobileErrors, []);
    await mobileContext.close();
    await context.close();
    console.log('OK: edytor pieśni — hasło, surowy .md, podgląd na żywo, pamięć hasła do zamknięcia karty, zapis i walidacja.');
  }

  // Nowe pliki pojawiają się bez restartu: dodajemy śpiewnik, błędny plik i zmieniamy tytuł.
  await writeFile(path.join(dir, 'dodany.md'), '---\nname: Dodany w locie\npriority: 0.5\n---\n## 1. Nowa pieśń\n[V1]\nTekst nowej pieśni\n');
  await writeFile(path.join(dir, 'zly.md'), 'brak nagłówka');
  await writeFile(path.join(dir, '_szkic.md'), '---\nname: Szkic\n---\n## 1. X\n[V1]\nx\n');
  await writeFile(path.join(dir, 'nowy.md'), sample.replace('Pieśń z akordami nad tekstem', 'Zmieniony tytuł'));
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(base); await page.waitForSelector('.song-card');
  assert.deepEqual(await page.locator('.section-heading h2').allInnerTexts(), ['Nowy zbiór', 'Dodany w locie', 'Śpiewnik Płocki', 'Śpiewnik Roxroth', 'Śpiewnik Pielgrzyma']);
  assert.equal(await page.locator('.song-card', { hasText: 'Zmieniony tytuł' }).count(), 1);
  await page.locator('#settingsOpen').click();
  assert.match(await page.locator('#libraryWarnings').innerText(), /zly\.md/);
  assert.equal(await page.getByRole('switch', { name: 'Pokaż Dodany w locie' }).isChecked(), true, 'nowy śpiewnik jest domyślnie włączony');
  await context.close();
  console.log('OK: nowy plik .md = nowy śpiewnik bez restartu; błędny plik zgłoszony; pliki z _ ignorowane.');
} finally {
  await browser.close(); server.kill(); await rm(dir, { recursive: true, force: true });
}
