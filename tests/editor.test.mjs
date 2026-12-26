import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extractSongBlock, replaceSongBlock } from '../lib/editor.mjs';
import { parseBook } from '../lib/songbook.mjs';

const source = `---
name: Test
---

## 1. Pierwsza
[V1]
Tekst pierwszy

## 2. Druga
capo: 2
[V1]
Tekst drugi  || D G

## 3. Trzecia
[V1]
Tekst trzeci
`;

test('wycinanie i podmiana bloku pieśni zachowują resztę pliku', () => {
  const block = extractSongBlock(source, '2');
  assert.equal(block.markdown, '## 2. Druga\ncapo: 2\n[V1]\nTekst drugi  || D G');
  const next = replaceSongBlock(source, '2', block.markdown.replace('Druga', 'Zmieniona').replace('D G', 'e A'));
  const parsed = parseBook(next, 't.md');
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(parsed.songs.map(s => [s.number, s.title, s.capo]), [['1', 'Pierwsza', undefined], ['2', 'Zmieniona', '2'], ['3', 'Trzecia', undefined]]);
  assert.deepEqual(parsed.songs[1].sections[0].lines[0], { t: 'Tekst drugi', r: ['e', 'A'] });
  assert.match(next, /^---\nname: Test\n---/);
  assert.ok(next.endsWith('\n'));
});

test('walidacja: numer, pusty blok, wiele pieśni, błędy składni', () => {
  assert.throws(() => extractSongBlock(source, '9'), /Nie znaleziono pieśni/);
  assert.throws(() => replaceSongBlock(source, '1', '## 2. Zły numer\nTekst'), /nie zmieniaj numeru/);
  assert.throws(() => replaceSongBlock(source, '1', ''), /nie może być pusta/);
  assert.throws(() => replaceSongBlock(source, '1', '## 1. A\nTekst\n## 2. B\nTekst'), /tylko jedną pieśń/);
  assert.throws(() => replaceSongBlock(source, '1', '## 1. A\n[V1]\n.D\nTekst || G\n'), /Nie można zapisać pieśni/);
  assert.throws(() => replaceSongBlock(source, '1', '## 1. A\n[V1]'), /Nie można zapisać pieśni/, 'pieśń bez tekstu');
});

test('podmiana w prawdziwym śpiewniku: bezstratna dla pozostałych pieśni', async () => {
  const file = new URL('../books/spiewnik-plocki.md', import.meta.url);
  const text = await readFile(file, 'utf8');
  const block = extractSongBlock(text, '3');
  const changed = block.markdown.replace('Bądź błogosławiony nasz Boże', 'Bądź błogosławiony, Panie nasz');
  const next = replaceSongBlock(text, '3', changed);
  const before = parseBook(text, 'a.md'), after = parseBook(next, 'a.md');
  assert.deepEqual(after.warnings, []);
  assert.equal(after.songs.length, before.songs.length);
  assert.equal(after.songs[2].title, 'Bądź błogosławiony, Panie nasz');
  assert.deepEqual(after.songs.filter((_, i) => i !== 2), before.songs.filter((_, i) => i !== 2));
});
