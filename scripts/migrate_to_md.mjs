// Jednorazowa konwersja data/import-catalog.json (wynik importera) -> books/*.md.
// Rozpoznanie fragmentów w PDF/Roxroth jest heurystyczne (markery "1.", "Ref.:", "Bridge" i puste linie).
// Po konwersji źródłem prawdy są pliki .md w katalogu books/ — edytuj je ręcznie.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data/import-catalog.json'), 'utf8'));

// --- rozpoznawanie akordów w starym formacie (tylko do migracji) ---
const token = /[A-Ha-h](?:is|es|#|b)?(?:maj|min|sus|dim|aug|add|m)?\d*(?:[+°-])?/y;
function chordTokens(text) {
  const out = [];
  let at = 0;
  while (at < text.length) {
    const gap = /^[\s()\[\]/|,.:–-]+/.exec(text.slice(at));
    if (gap) { out.push({ text: gap[0], chord: false }); at += gap[0].length; continue; }
    const repeat = /^(?:[x×]\s*\d+|\d+\s*[x×])/i.exec(text.slice(at));
    if (repeat) { out.push({ text: repeat[0], chord: false }); at += repeat[0].length; continue; }
    token.lastIndex = at;
    const m = token.exec(text);
    if (!m) return null;
    out.push({ text: m[0], chord: true }); at = token.lastIndex;
  }
  return out.some(t => t.chord) ? out : null;
}
const spaced = tokens => tokens.map((t, i) => (t.chord && tokens[i - 1]?.chord ? ' ' : '') + t.text).join('').trim().split(/\s+/);
const looksLikeWord = s => /^[a-h]{3,}$/.test(s.trim()); // "ach", "dach" — to słowa, nie akordy
const NOTE = /capo\s*\d|^\([^)]*\d[^)]*\)(?:\s*\|.*)?$/i;

function parseLine(raw) {
  const line = raw.trimEnd();
  const parts = line.split(/\t+| {2,}/).filter(Boolean);
  if (parts.length > 1) {
    const last = parts.at(-1).trim();
    const tokens = !looksLikeWord(last) && chordTokens(last);
    if (tokens) return { text: parts.slice(0, -1).join(' ').trim(), chords: spaced(tokens) };
  }
  const trimmed = line.trim();
  const standalone = !looksLikeWord(trimmed) && chordTokens(trimmed);
  if (standalone) return { text: '', chords: spaced(standalone) };
  return { text: trimmed };
}

function parseNote(text, meta) {
  const notes = [];
  for (const part of text.split('|').map(s => s.trim()).filter(Boolean)) {
    const c = /^capo\s*(\d+)$/i.exec(part);
    if (c) meta.capo = c[1]; else notes.push(part);
  }
  if (notes.length) meta.note = [meta.note, ...notes].filter(Boolean).join(' | ');
}

function markerOf(text) {
  let m = /^Ref(?:ren)?\b\s*(\d+)?\s*[.:]*\s*(.*)$/i.exec(text);
  if (m) return { kind: 'C', n: m[1], rest: m[2] };
  m = /^Bridge\b\s*(\d+)?\s*[.:]*\s*(.*)$/i.exec(text);
  if (m) return { kind: 'B', n: m[1], rest: m[2] };
  m = /^(\d+)\.\s*(.*)$/.exec(text);
  if (m) return { kind: 'V', n: m[1], rest: m[2] };
  return null;
}

function convertBlocks(body, withChords) {
  const meta = {};
  const sections = [];
  let cur = null, afterBlank = false, started = false, lastV = 0;
  // Gdy w pieśni są numerowane zwrotki ("1."), bloki bez etykiety to zwykle refren.
  const hasNumberedVerses = body.split('\n').some(l => /^\s*\d+\.\s/.test(l));
  const start = (kind, n, suffix = '') => {
    if (kind === 'V') lastV = Number(n) || lastV + 1;
    cur = { kind, n: kind === 'V' ? lastV : (n ?? ''), suffix, lines: [] };
    sections.push(cur);
  };
  for (const raw of body.split('\n')) {
    const t = raw.trim();
    if (!t) { afterBlank = true; continue; }
    if (!started && NOTE.test(t)) { parseNote(t, meta); continue; }
    const parsed = withChords ? parseLine(raw) : { text: t };
    const mk = parsed.text ? markerOf(parsed.text) : null;
    if (mk) {
      start(mk.kind, mk.n);
      started = true;
      parsed.text = mk.rest;
    } else if (!cur || afterBlank) {
      start(hasNumberedVerses ? 'C' : 'V', null);
      started = true;
    }
    afterBlank = false;
    if (!parsed.text && !parsed.chords) continue;
    cur.lines.push(parsed);
  }
  return { meta, sections };
}

function convertHeadings(body) {
  const sections = [];
  let cur = null;
  for (const raw of body.split('\n')) {
    const t = raw.trim();
    if (!t) continue;
    const h = /^(Zwrotka|Refren)\s*(\d+)?([A-Za-z])?$/i.exec(t);
    if (h) {
      cur = { kind: /^z/i.test(h[1]) ? 'V' : 'C', n: h[2] ?? '', suffix: h[3] ?? '', lines: [] };
      sections.push(cur);
    } else {
      if (!cur) { cur = { kind: 'V', n: '1', suffix: '', lines: [] }; sections.push(cur); }
      cur.lines.push({ text: t });
    }
  }
  return { meta: {}, sections };
}

function escapeText(text) {
  if (text.includes('||')) throw new Error('Tekst zawiera ||: ' + text);
  return /^[.;\[\\#]/.test(text) ? '\\' + text : text;
}

function oneLine(value, what) {
  if (/\n/.test(value)) throw new Error(what + ' zawiera nową linię');
  return value.trim();
}

function renderSong(song, book, data) {
  const out = [`## ${song.number}. ${oneLine(song.title, 'tytuł')}`];
  const meta = data.meta;
  if (meta.capo) out.push(`capo: ${meta.capo}`);
  if (meta.note) out.push(`nota: ${oneLine(meta.note, 'nota')}`);
  if (song.page) out.push(`strona: ${song.page}`);
  if (song.url && song.url !== book.url) out.push(`url: ${song.url}`);
  if (song.bible?.ref) out.push(`biblia: ${oneLine(song.bible.ref, 'biblia')}`);
  if (song.bible?.text) out.push(`biblia-tekst: ${oneLine(song.bible.text, 'biblia-tekst')}`);
  if (song.bible?.url) out.push(`biblia-url: ${oneLine(song.bible.url, 'biblia-url')}`);
  if (song.theme) out.push(`temat: ${oneLine(song.theme, 'temat')}`);
  for (const s of data.sections) {
    out.push('', `[${s.kind}${s.n}${s.suffix}]`);
    for (const l of s.lines) {
      if (l.chords && !l.text) out.push('|| ' + l.chords.join(' ')); // wiersz instrumentalny
      else if (l.chords) out.push(`${escapeText(l.text)}  || ${l.chords.join(' ')}`);
      else out.push(escapeText(l.text));
    }
  }
  return out.join('\n');
}

const books = [
  { id: 'moj', file: 'spiewnik-plocki.md', name: 'Śpiewnik Płocki', subtitle: 'Płock · czerwiec 2026', priority: 1 },
  { id: 'roxroth', file: 'roxroth.md', name: 'Śpiewnik Roxroth', subtitle: 'Pieśni uwielbienia · roxroth.pl', priority: 2 },
  { id: 'pielgrzyma', file: 'spiewnik-pielgrzyma.md', name: 'Śpiewnik Pielgrzyma', subtitle: 'Teksty · KECh Bydgoszcz', priority: 3 }
];

export function migrateToDirectory(outDir = path.join(root, 'books')) {
  fs.mkdirSync(outDir, { recursive: true });
  const result = [];
  for (const def of books) {
    const original = catalog.books.find(b => b.id === def.id);
    const book = { ...def, url: original.url };
    const songs = catalog.songs.filter(s => s.source === def.id);
    const parts = [
      '---', `id: ${book.id}`, `name: ${book.name}`, `subtitle: ${book.subtitle}`, `priority: ${book.priority}`, `url: ${book.url}`, '---', '',
      `# ${book.name}`, '',
      '<!-- Format: docs/FORMAT.md. Nowa pieśń = nagłówek "## numer. Tytuł", potem fragmenty [V1], [C], [B]... -->', ''
    ];
    for (const song of songs) {
      const data = def.id === 'pielgrzyma' ? convertHeadings(song.body) : convertBlocks(song.body, true);
      parts.push(renderSong(song, book, data), '');
    }
    fs.writeFileSync(path.join(outDir, def.file), parts.join('\n'), 'utf8');
    result.push({ file: def.file, count: songs.length });
  }
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const { file, count } of migrateToDirectory()) console.log(file, count);
}
