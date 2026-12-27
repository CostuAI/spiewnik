// Sprawdza, że konwersja do .md niczego nie zgubiła: porównuje litery i cyfry
// oryginalnego tekstu z tym, co odczytuje parser ze świeżo wygenerowanych plików .md.
// (Pliki books/*.md są edytowalne, więc nie służą już jako wzorzec migracji.)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLibrary } from '../lib/songbook.mjs';
import { migrateToDirectory } from './migrate_to_md.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const original = JSON.parse(fs.readFileSync(path.join(root, 'data/import-catalog.json'), 'utf8'));
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spiewnik-migracja-'));
let library;
try { migrateToDirectory(outDir); library = await loadLibrary(outDir); }
finally { fs.rmSync(outDir, { recursive: true, force: true }); }
const bySong = new Map(library.songs.map(s => [s.id, s]));
// znaczniki powtórzeń (/x2, (x2)) parser zamienia na klamry/liczby — pomijamy je po obu stronach
const alnum = s => [...s.replace(/:?\/:?\s*(?:x\s*\d+|\d+\s*x)|\(\s*(?:x\s*\d+|\d+\s*x)\s*\)/gi, '').replace(/[^\p{L}\p{N}]/gu, '')].sort().join('');
const NOTE = /capo\s*\d|^\([^)]*\d[^)]*\)(?:\s*\|.*)?$/i;
let bad = 0, checked = 0;

for (const song of original.songs) {
  const parsed = bySong.get(song.id);
  if (!parsed) { console.log('BRAK', song.id); bad++; continue; }
  // oryginał bez nagłówków fragmentów i notatek (te trafiają do osobnych pól)
  let started = false;
  const kept = [];
  for (const line of song.body.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (!started && NOTE.test(t)) continue;
    started = true;
    if (song.source === 'pielgrzyma') { kept.push(t.replace(/^(Zwrotka|Refren)\s*\d*[A-Za-z]?$/i, '')); continue; }
    kept.push(t
      .replace(/^Ref(?:ren)?\b\s*\d*\s*[.:]*/i, '')
      .replace(/^Bridge\b\s*\d*\s*[.:]*/i, '')
      .replace(/^\d+\.\s*/, ''));
  }
  const expected = alnum(kept.join(''));
  const got = alnum(parsed.sections.flatMap(s => s.lines).map(l => (l.t ?? '') + (l.r ?? l.i ?? []).join('')).join('') + (parsed.note ?? '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 0));
  checked++;
  if (expected !== got) {
    bad++;
    if (bad <= 15) {
      const a = [...expected], b = [...got];
      console.log('RÓŻNICA', song.id, song.title, `(oczekiwano ${a.length} znaków, jest ${b.length})`);
    }
  }
}
const counts = original.books.map(b => `${b.id}: ${original.songs.filter(s => s.source === b.id).length} → ${library.songs.filter(s => s.source === b.id).length}`);
console.log(counts.join(' | '));
console.log(`sprawdzono ${checked} pieśni, niezgodnych: ${bad}, ostrzeżeń parsera: ${library.warnings.length}`);
for (const w of library.warnings.slice(0, 10)) console.log('  !', w);
process.exit(bad || library.warnings.length ? 1 : 0);
