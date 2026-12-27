import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { migrateToDirectory } from '../scripts/migrate_to_md.mjs';
import { loadLibrary, parseBook, buildLibrary, orderBooks, isBookFile } from '../lib/songbook.mjs';
import { normalize, transpose, searchSongs, songSearchText } from '../public/music.js';

const books = fileURLToPath(new URL('../books/', import.meta.url));
const library = await loadLibrary(books);
const songs = library.songs.map(s => ({ ...s, search: songSearchText(s) }));
const book = (extra = '', name = 'Test') => `---\nname: ${name}\n${extra}---\n`;

test('trzy śpiewniki z plików .md: komplet pieśni, nazwy, kolejność i brak ostrzeżeń', () => {
  assert.deepEqual(library.warnings, []);
  assert.deepEqual(library.books.map(b => [b.id, b.name, b.count]), [['moj', 'Śpiewnik Płocki', 281], ['roxroth', 'Śpiewnik Roxroth', 203], ['pielgrzyma', 'Śpiewnik Pielgrzyma', 875]]);
  assert.equal(songs.length, 1359);
  assert.equal(new Set(songs.map(s => s.id)).size, songs.length);
  for (const s of songs) { assert.ok(s.title.trim()); assert.ok(s.sections.length); assert.ok(s.url.startsWith('https://')); }
  assert.deepEqual(songs.filter(s => s.source === 'moj').map(s => Number(s.number)), Array.from({ length: 281 }, (_, i) => i + 1));
});

test('migracja jest bezstratna wobec pierwotnych danych', async () => {
  const { readFile } = await import('node:fs/promises');
  const original = JSON.parse(await readFile(new URL('../data/import-catalog.json', import.meta.url), 'utf8'));
  // znaczniki powtórzeń (/x2, (x2)) parser zamienia na klamry/liczby — pomijamy je po obu stronach
  const alnum = s => [...s.replace(/:?\/:?\s*(?:x\s*\d+|\d+\s*x)|\(\s*(?:x\s*\d+|\d+\s*x)\s*\)/gi, '').replace(/[^\p{L}\p{N}]/gu, '')].sort().join('');
  const NOTE = /capo\s*\d|^\([^)]*\d[^)]*\)(?:\s*\|.*)?$/i;
  // Sprawdzamy świeżą migrację z danych źródłowych (pliki books/*.md można już dowolnie edytować).
  const dir = mkdtempSync(path.join(tmpdir(), 'spiewnik-migracja-'));
  let migrated;
  try { migrateToDirectory(dir); migrated = await loadLibrary(dir); }
  finally { rmSync(dir, { recursive: true, force: true }); }
  assert.deepEqual(migrated.warnings, []);
  const byId = new Map(migrated.songs.map(s => [s.id, s]));
  const broken = [];
  for (const o of original.songs) {
    let started = false;
    const kept = [];
    for (const raw of o.body.split('\n')) {
      const t = raw.trim();
      if (!t || (!started && NOTE.test(t))) continue;
      started = true;
      kept.push(o.source === 'pielgrzyma' ? t.replace(/^(Zwrotka|Refren)\s*\d*[A-Za-z]?$/i, '')
        : t.replace(/^Ref(?:ren)?\b\s*\d*\s*[.:]*/i, '').replace(/^Bridge\b\s*\d*\s*[.:]*/i, '').replace(/^\d+\.\s*/, ''));
    }
    const s = byId.get(o.id);
    const got = s?.sections.flatMap(x => x.lines).map(l => (l.t ?? '') + (l.r ?? l.i ?? []).join('')).join('');
    if (!s || alnum(kept.join('')) !== alnum(got)) broken.push(o.id);
  }
  assert.deepEqual(broken, []); // nic nie zginęło: litery, cyfry i akordy każdej pieśni się zgadzają
});

test('nagłówek pliku: pola, aliasy, id z nazwy pliku i walidacja', () => {
  const ok = parseBook(`${book('priorytet: 2\nopis: Opis\nurl: https://x.pl\n', 'Mój zbiór')}\n## 1. A\n[V1]\nTekst\n`, 'moj-zbior.md');
  assert.deepEqual(ok.warnings, []);
  assert.deepEqual([ok.book.id, ok.book.name, ok.book.priority, ok.book.subtitle, ok.book.url], ['moj-zbior', 'Mój zbiór', 2, 'Opis', 'https://x.pl']);
  assert.equal(parseBook(`${book('id: Własne ID\n')}\n## 1. A\n[V1]\nx\n`, 'a.md').book.id, 'wlasne-id');
  assert.equal(parseBook('## 1. A\n[V1]\nx\n', 'a.md').book, null);
  assert.equal(parseBook('---\nopis: x\n---\n', 'a.md').book, null);
  assert.equal(parseBook('---\nname: X\n', 'a.md').book, null);
  assert.equal(parseBook(`${book('priority: abc\n')}\n## 1. A\n[V1]\nx\n`, 'a.md').book.priority, null);
});

test('kolejność śpiewników: priorytet rosnąco, potem alfabetycznie; bez priorytetu na końcu', () => {
  const make = (name, priority) => ({ id: name, name, priority });
  const sorted = orderBooks([make('Żółty', null), make('Beta', 5), make('Alfa', null), make('Gamma', 1), make('Delta', 5), make('Ącki', null)]);
  assert.deepEqual(sorted.map(b => b.name), ['Gamma', 'Beta', 'Delta', 'Alfa', 'Ącki', 'Żółty']);
});

test('nowy plik dodaje śpiewnik; błędne pliki są pomijane z ostrzeżeniem, duplikaty id też', () => {
  const lib = buildLibrary([
    { file: 'a.md', source: `${book('priority: 1\n', 'A')}\n## 1. Pieśń\n[V1]\nTekst\n` },
    { file: 'b.md', source: `${book('id: a\n', 'Kopia')}\n## 1. Pieśń\n[V1]\nTekst\n` },
    { file: 'c.md', source: 'brak nagłówka' },
    { file: 'd.md', source: `${book('', 'D')}\n## 1. Pusta\n## 2. Dobra\n[V1]\nTekst\n## 2. Druga z tym numerem\n[V1]\nTekst\n` }
  ]);
  assert.deepEqual(lib.books.map(b => [b.id, b.count]), [['a', 1], ['d', 1]]);
  assert.equal(lib.warnings.length, 4);
  assert.deepEqual(lib.songs.map(s => s.id), ['a:1', 'd:2']);
  assert.ok(!isBookFile('_szablon.md') && !isBookFile('README.md') && !isBookFile('notatki.txt') && isBookFile('Nowy.MD'));
});

test('fragmenty: V/C/B/P/T/I/O, numeracja, aliasy i własne nazwy', () => {
  const { songs: [song] } = parseBook(`${book()}\n## 7. Test\n[V]\na\n[V]\nb\n[C]\nc\n[c2]\nc2\n[B]\nd\n[P]\ne\n[T]\nf\n[I]\ng\n[Outro]\nh\n[Zwrotka 3A]\ni\n[Solo]\nj\n`, 't.md');
  assert.deepEqual(song.sections.map(s => [s.k, s.label]), [['V', 'Zwrotka 1'], ['V', 'Zwrotka 2'], ['C', 'Refren'], ['C', 'Refren 2'], ['B', 'Bridge'], ['P', 'Przedrefren'], ['T', 'Tag'], ['I', 'Intro'], ['O', 'Outro'], ['V', 'Zwrotka 3A'], ['X', 'Solo']]);
});

test('akordy po prawej (||), nad tekstem (.), wiersz instrumentalny i znak ucieczki', () => {
  const { songs: [song], warnings } = parseBook(`${book()}
## 1. Akordy
autor: Jan Kowalski
capo: 2
nota: (Jan 3, 16)
; komentarz pomijany
[V1]
Pierwszy wiersz  || D G
.D     A
Drugi wiersz
|| e A D
\\.Zaczyna się kropką
\\[nie znacznik]
[C]
.Am
Wiersz z akordem na początku
.   G
ab
`, 't.md');
  assert.deepEqual(warnings, []);
  assert.equal(song.capo, '2'); assert.equal(song.note, '(Jan 3, 16)'); assert.equal(song.author, 'Jan Kowalski');
  const [v1, c] = song.sections;
  assert.deepEqual(v1.lines[0], { t: 'Pierwszy wiersz', r: ['D', 'G'] });
  assert.deepEqual(v1.lines[1], { t: 'Drugi wiersz', a: [{ c: 'D', t: 'Drugi ' }, { c: 'A', t: 'wiersz' }] });
  assert.deepEqual(v1.lines[2], { t: '', i: ['e', 'A', 'D'] });
  assert.equal(v1.lines[3].t, '.Zaczyna się kropką');
  assert.equal(v1.lines[4].t, '[nie znacznik]');
  assert.deepEqual(c.lines[0].a.map(p => [p.c, p.t]), [['Am', 'Wiersz z akordem na początku']]);
  // akord za końcem tekstu: tekst zostaje w całości, akord dostaje pusty segment
  assert.deepEqual(c.lines[1].a, [{ t: 'ab' }, { c: 'G', t: '' }]);
  assert.equal(c.lines[1].t, 'ab');
});

test('metadane pieśni: autor i alias author trafiają do katalogu, brak autora nie tworzy pola', () => {
  const { songs: [withAuthor, withAlias, without] } = parseBook(`${book()}
## 1. Pierwsza
autor: Jan Kowalski
[V1]
Tekst
## 2. Druga
author: Anna Nowak
[V1]
Tekst
## 3. Trzecia
[V1]
Tekst
`, 't.md');
  assert.equal(withAuthor.author, 'Jan Kowalski');
  assert.equal(withAlias.author, 'Anna Nowak');
  assert.equal('author' in without, false);
  const { songs: [edited] } = parseBook(`${book()}\n## 1. X\nautor: Zmieniony Autor\n[V1]\nx\n`, 't.md');
  assert.equal(edited.author, 'Zmieniony Autor');
});

test('powtórzenia: /…/x2 jako klamra, (x2) i /…/x3 w jednym wierszu, /: :/, // //, znacznik w środku wiersza', () => {
  const { songs: [song], warnings } = parseBook(`${book()}
## 1. Powtórzenia
[V1]
/ Pierwszy wiersz klamry,  || D
drugi wiersz klamry /x2  || A
Jeden wiersz (x3)
/ Jeden wiersz w ukośnikach /x4
/: Stary zapis
z dwukropkami :/ x 2
// Podwójny ukośnik
koniec //x2
Duchu Pana, /x2 Gołębico
Dzisiaj jest dzień, /x2 który dał nam Pan, /x2
Ala / ma kota /x2
Autor/
/ Klamra
z wierszem (x2) /x3
[C]
/ Otwarta bez zamknięcia
`, 't.md');
  assert.deepEqual(warnings, []);
  const [v, c] = song.sections;
  assert.deepEqual(v.lines.map(l => [l.t, l.rep ?? 0]), [
    ['Pierwszy wiersz klamry,', 0], ['drugi wiersz klamry', 0], ['Jeden wiersz', 3], ['Jeden wiersz w ukośnikach', 4],
    ['Stary zapis', 0], ['z dwukropkami', 0], ['Podwójny ukośnik', 0], ['koniec', 0],
    ['Duchu Pana, /x2 Gołębico', 0], ['Dzisiaj jest dzień, /x2 który dał nam Pan, /x2', 0], ['Ala / ma kota /x2', 0],
    ['Autor/', 0], ['Klamra', 0], ['z wierszem', 2]
  ]);
  assert.deepEqual(v.lines[0].r, ['D']);
  assert.deepEqual(v.repeats, [{ from: 0, to: 1, n: 2 }, { from: 4, to: 5, n: 2 }, { from: 6, to: 7, n: 2 }, { from: 12, to: 13, n: 3 }]);
  assert.equal(c.repeats, undefined, 'niezamknięta klamra nie jest rysowana');
  assert.equal(c.lines[0].t, 'Otwarta bez zamknięcia');
  assert.equal('repOpen' in c, false);
});

test('akordy nad tekstem w stylu OpenSong (spacja w pierwszej kolumnie) i szablon książki', async () => {
  const { songs: [song] } = parseBook(`${book()}\n## 1. X\n[V1]\n.D    A\n Ala ma kota\n.G\nBez spacji\n`, 't.md');
  assert.deepEqual(song.sections[0].lines[0], { t: 'Ala ma kota', a: [{ c: 'D', t: 'Ala m' }, { c: 'A', t: 'a kota' }] });
  assert.deepEqual(song.sections[0].lines[1].a, [{ c: 'G', t: 'Bez spacji' }]);
  const { readFile } = await import('node:fs/promises');
  const template = parseBook(await readFile(new URL('../books/_szablon.md', import.meta.url), 'utf8'), '_szablon.md');
  assert.deepEqual(template.warnings, []);
  assert.equal(template.songs.length, 2);
  assert.equal(template.songs[0].author, 'Autor pieśni');
  assert.deepEqual(template.songs[1].sections.map(s => s.label), ['Intro', 'Zwrotka 1', 'Przedrefren', 'Refren', 'Bridge', 'Tag']);
  assert.deepEqual(template.songs[1].sections[1].lines[0].a, [{ t: 'Chwalcie ' }, { c: 'D', t: 'Pana, ' }, { c: 'G', t: 'wszyscy ludzie' }], 'szablon: akordy w środku wiersza');
  assert.deepEqual(template.songs[1].sections[1].lines[1].a, [{ c: 'e', t: 'Niech się ' }, { c: 'G', t: 'raduje ca' }, { c: 'D', t: 'ła ziemia' }], 'szablon: akordy nad tekstem');
});

test('akordy w środku wiersza (||): nad słowami, kilka na raz, na końcu i instrumentalne', () => {
  const { songs: [song], warnings } = parseBook(`${book()}
## 1. Inline
[V1]
Ala || D ma || G kota
|| D Ala ma kota
Ala || D G ma kota
Ala || D ma kota || G
Ala || D G
|| e A D
Ala || h D A e /x2
Ala || ma kota
To Bóg jest naszym boh||G aterem,
`, 't.md');
  const lines = song.sections[0].lines;
  assert.deepEqual(lines[0], { t: 'Ala ma kota', a: [{ t: 'Ala ' }, { c: 'D', t: 'ma ' }, { c: 'G', t: 'kota' }] });
  assert.deepEqual(lines[1], { t: 'Ala ma kota', a: [{ c: 'D', t: 'Ala ma kota' }] });
  assert.deepEqual(lines[2], { t: 'Ala ma kota', a: [{ t: 'Ala ' }, { c: 'D G', t: 'ma kota' }] });
  assert.deepEqual(lines[3], { t: 'Ala ma kota', a: [{ t: 'Ala ' }, { c: 'D', t: 'ma kota ' }, { c: 'G', t: '' }] });
  assert.deepEqual(lines[4], { t: 'Ala', r: ['D', 'G'] }, 'akordy na końcu wiersza jak dotąd po prawej');
  assert.deepEqual(lines[5], { t: '', i: ['e', 'A', 'D'] });
  assert.deepEqual(lines[6], { t: 'Ala', r: ['h', 'D', 'A', 'e', '/x2'] }, 'stare oznaczenia po prawej bez zmian');
  assert.deepEqual(lines[7], { t: 'Ala ma kota' }, 'brak rozpoznanego akordu: tekst zostaje');
  assert.deepEqual(lines[8], { t: 'To Bóg jest naszym bohaterem,', a: [{ t: 'To Bóg jest naszym boh' }, { c: 'G', t: 'aterem,' }] }, 'akord w środku słowa nie dodaje spacji');
  assert.equal(warnings.length, 1);
});

test('mieszanie linii akordów nad tekstem z akordami w wierszu daje ostrzeżenie', () => {
  const { songs: [song], warnings } = parseBook(`${book()}\n## 1. X\n[V1]\n.D       G\nAla || G ma kota\n`, 't.md');
  assert.equal(warnings.length, 1);
  assert.equal(song.sections[0].lines[0].t, 'Ala ma kota');
  assert.deepEqual(song.sections[0].lines[0].a.map(p => p.c), ['D', 'G']);
});

test('akordy obydwu stylów w jednym wierszu dają ostrzeżenie zamiast cichej utraty', () => {
  const { warnings } = parseBook(`${book()}\n## 1. X\n[V1]\n.D\nWiersz || G\n`, 't.md');
  assert.equal(warnings.length, 1);
});

test('wyszukiwanie bez polskich znaków, po numerze, tekście i wielu słowach', () => {
  const search = (q, enabled = ['moj', 'roxroth', 'pielgrzyma']) => searchSongs(songs, q, enabled, [], false, 'number');
  assert.equal(normalize('ŁĄĆĘŃÓŚŹŻ'), 'lacenoszz');
  assert.ok(search('blogoslawiony').length > 5);
  assert.ok(search('281', ['moj']).some(s => s.id === 'moj:281'));
  assert.ok(search('zywot wieczny').some(s => s.id === 'moj:1'));
  assert.ok(search('bog swiat').length);
  assert.equal(search('xyz_nieistniejace').length, 0);
  assert.equal(search('', []).length, 0);
  assert.ok(search('Jezus', ['roxroth']).every(s => s.source === 'roxroth'));
  assert.equal(searchSongs(songs, '', ['moj', 'roxroth'], ['moj:1'], true, 'number').map(s => s.id).join(), 'moj:1');
});

test('transpozycja polskich akordów: nawiasy, basy i zawijanie oktaw', () => {
  assert.equal(transpose('D', 2), 'E'); assert.equal(transpose('a', 2), 'h');
  assert.equal(transpose('H7', 1), 'C7'); assert.equal(transpose('fis', -2), 'e');
  assert.equal(transpose('B', 1), 'H'); assert.equal(transpose('C', -1), 'H');
  assert.equal(transpose('Cis', 12), 'Cis'); assert.equal(transpose('G', 0), 'G');
  assert.equal(transpose('(E)', 2), '(Fis)'); assert.equal(transpose('A/Cis', 2), 'H/Dis');
  assert.equal(transpose('Asus4', 2), 'Hsus4'); assert.equal(transpose('x2', 3), 'x2'); assert.equal(transpose('/a', 2), '/h');
});

test('przykładowe pieśni po migracji mają oczekiwaną strukturę', () => {
  const byId = id => songs.find(s => s.id === id);
  assert.deepEqual(byId('moj:3').sections.map(s => s.label), ['Refren', 'Zwrotka 1', 'Zwrotka 2']);
  assert.equal(byId('moj:1').capo, '2');
  assert.deepEqual(byId('pielgrzyma:001').sections.map(s => s.label).slice(0, 3), ['Zwrotka 1', 'Refren', 'Zwrotka 2']);
  assert.equal(byId('roxroth:003').sections.some(s => s.k === 'C'), true);
  assert.ok(path.basename(books));
});
