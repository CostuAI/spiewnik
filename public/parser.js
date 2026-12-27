// Parser śpiewników w formacie Markdown (zob. docs/FORMAT.md).
// Czysty moduł ESM: działa w Node i bezpośrednio w przeglądarce (podgląd i walidacja na GitHub Pages).

export const basename = file => String(file).split(/[\\/]/).pop();
const KINDS = {
  v: ['V', 'Zwrotka'], z: ['V', 'Zwrotka'], verse: ['V', 'Zwrotka'], zwrotka: ['V', 'Zwrotka'],
  c: ['C', 'Refren'], r: ['C', 'Refren'], chorus: ['C', 'Refren'], refren: ['C', 'Refren'], ref: ['C', 'Refren'],
  b: ['B', 'Bridge'], m: ['B', 'Bridge'], bridge: ['B', 'Bridge'], most: ['B', 'Bridge'],
  p: ['P', 'Przedrefren'], prechorus: ['P', 'Przedrefren'], przedrefren: ['P', 'Przedrefren'],
  t: ['T', 'Tag'], tag: ['T', 'Tag'],
  i: ['I', 'Intro'], intro: ['I', 'Intro'],
  o: ['O', 'Outro'], outro: ['O', 'Outro']
};
const BOOK_KEYS = { id: 'id', name: 'name', nazwa: 'name', subtitle: 'subtitle', opis: 'subtitle', priority: 'priority', priorytet: 'priority', url: 'url' };
const SONG_KEYS = {
  autor: 'author', author: 'author', capo: 'capo', nota: 'note', note: 'note', url: 'url', zrodlo: 'url', strona: 'page', page: 'page',
  biblia: 'bibleRef', bible: 'bibleRef', 'biblia-tekst': 'bibleText', 'bible-text': 'bibleText', 'biblia-url': 'bibleUrl', 'bible-url': 'bibleUrl',
  temat: 'theme', theme: 'theme'
};

export const slug = text => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/gi, 'l').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function describeSection(marker, state) {
  const text = marker.trim();
  const m = /^([^\d\s]+)\s*(\d+)?\s*([A-Za-z]?)$/.exec(text);
  const info = m && KINDS[m[1].toLowerCase()];
  if (!info) return { k: 'X', n: null, label: text, lines: [] };
  const [k, name] = info;
  let n = m[2] ? Number(m[2]) : null;
  if (k === 'V') { if (n == null) n = state.lastVerse + 1; state.lastVerse = n; }
  return { k, n, label: n == null ? name : `${name} ${n}${m[3] ?? ''}`, lines: [] };
}

// Akord w zapisie polskim (H, B, cis, fis, Asus4, D/Fis, (E), x2 jako powtórzenie itp.).
const ROOT = '[A-Ha-h](?:is|es|#|b)?';
const CHORD_UNIT = `(?:sus\\d*|maj\\d*|min\\d*|dim\\d*|aug\\d*|add\\d*|no\\d*|omit\\d*|m\\d*|M\\d*|[+\\-]|\\d+|x\\d+|\\([A-Ha-h0-9#b/|+\\-()]*\\)|\\|${ROOT}|\\/${ROOT}|\\/|[)\\]])`;
const CHORD_TOKEN = new RegExp(`^(?:[(\\[]*\\/?${ROOT}${CHORD_UNIT}*|[()/]|\\/?x\\d+)$`);

function parseChordPart(part) {
  let pos = 0;
  while (pos < part.length && /\s/.test(part[pos])) pos++;
  const chords = [];
  while (pos < part.length) {
    let end = pos;
    while (end < part.length && !/\s/.test(part[end])) end++;
    const token = part.slice(pos, end);
    if (!CHORD_TOKEN.test(token)) break;
    chords.push(token);
    pos = end;
    while (pos < part.length && /\s/.test(part[pos])) pos++;
  }
  return { chords, lyric: part.slice(pos) };
}

// Wiersz z akordami:
// - brak ||: zwykły tekst,
// - jedno || na końcu z samymi akordami: akordy po prawej (lub wiersz instrumentalny gdy brak tekstu),
// - || w środku / kilka ||: akordy nad tekstem w miejscu znacznika, np. "Ala || D ma || G kota".
function parseChordLine(raw, warn, lineNo) {
  const parts = raw.split('||');
  if (parts.length === 1) return { t: raw.trim() };
  if (parts.length === 2) {
    const after = parseChordPart(parts[1]);
    if (after.chords.length && !after.lyric.trim()) {
      const t = parts[0].trim();
      return t ? { t, r: after.chords } : { t: '', i: after.chords };
    }
    if (!after.chords.length && !after.lyric.trim()) return { t: parts[0].trim() };
  }
  const segments = [];
  // Spacje przed || należą do tekstu („boh||G aterem” = „bohaterem”, a „Ala || D ma” = „Ala ma”).
  const head = parts[0].replace(/^\s+/, '');
  if (head.trim()) segments.push({ t: head });
  let held = [], warned = false;
  for (let i = 1; i < parts.length; i++) {
    const part = parseChordPart(parts[i]);
    if (part.chords.length && !part.lyric.trim() && i < parts.length - 1) { held.push(...part.chords); continue; }
    const chords = [...held, ...part.chords]; held = [];
    if (!chords.length && part.lyric.trim()) {
      if (!warned) { warn(`linia ${lineNo}: po || nie rozpoznano akordu — tekst zostaje bez akordu`); warned = true; }
    }
    if (!chords.length && !part.lyric.trim()) continue;
    if (chords.length) segments.push({ c: chords.join(' '), t: part.lyric });
    else segments.push({ t: part.lyric });
  }
  if (held.length) segments.push({ c: held.join(' '), t: '' });
  if (!segments.length) return { t: '' };
  if (!segments.some(s => s.c)) return { t: segments.map(s => s.t).join('').trim() };
  return { t: segments.map(s => s.t).join('').trim(), a: segments };
}

function aboveSegments(chordLine, lyric) {
  const marks = [...chordLine.matchAll(/\S+/g)].map(m => ({ chord: m[0], col: m.index }));
  const segments = [];
  if (marks[0].col > 0) segments.push({ t: lyric.slice(0, marks[0].col) });
  marks.forEach((mark, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].col : lyric.length;
    segments.push({ c: mark.chord, t: lyric.slice(mark.col, Math.max(end, mark.col)) });
  });
  return segments.filter(s => s.c || s.t);
}

// Powtórzenia (znaczniki widoczne tylko w edytorze):
// - "/ tekst" … "tekst /x2" (też "/: … :/ x 2") — powtórzenie kilku wierszy → klamra z liczbą,
// - "tekst (x2)" albo "/ tekst /x2" w jednym wierszu — powtórzenie tego wiersza → liczba po lewej,
// - "/x2" lub "(x2)" w środku wiersza zostaje w tekście (czytnik pokazuje je jako znacznik powtórzenia frazy).
const REP_COUNT = '(?:x\\s*(\\d+)|(\\d+)\\s*x)';
const REP_OPEN = new RegExp(`^\\s*\\/{1,2}:?(?!\\s*${REP_COUNT})\\s*`, 'i');
const REP_CLOSE = new RegExp(`\\s*:?\\/{1,2}\\s*(?:${REP_COUNT})?\\s*$`, 'i');
const REP_PAREN = new RegExp(`\\s*\\(\\s*${REP_COUNT}\\s*\\)\\s*$`, 'i');
export const REP_INLINE = new RegExp(`\\s*:?\\/{1,2}:?\\s*${REP_COUNT}|\\(\\s*${REP_COUNT}\\s*\\)`, 'gi');
// Początek frazy w środku wiersza: „Ala / ma kota /x2” (ukośnik otoczony spacjami, nie będący zamknięciem).
export const REP_PHRASE_OPEN = new RegExp(`(?<=^|\\s)\\/{1,2}:?(?!\\s*${REP_COUNT})(?=\\s+\\S)`, 'gi');
const hasPhrase = text => { REP_INLINE.lastIndex = 0; REP_PHRASE_OPEN.lastIndex = 0; return REP_INLINE.test(text) || REP_PHRASE_OPEN.test(text); };
const repCount = m => Number(m[1] || m[2]) || 2;

function stripLine(line, re, atStart) {
  if (line.a) {
    const segs = line.a;
    let idx = -1;
    if (atStart) idx = segs.findIndex(s => s.t.trim());
    else for (let i = segs.length - 1; i >= 0; i--) if (segs[i].t.trim()) { idx = i; break; }
    if (idx < 0) return null;
    const m = re.exec(segs[idx].t); if (!m) return null;
    segs[idx].t = segs[idx].t.slice(0, m.index) + segs[idx].t.slice(m.index + m[0].length);
    line.a = segs.filter(s => s.c || s.t);
    line.t = line.a.map(s => s.t).join('').trim();
    if (!line.a.some(s => s.c)) delete line.a;
    return m;
  }
  const m = re.exec(line.t); if (!m) return null;
  line.t = (line.t.slice(0, m.index) + line.t.slice(m.index + m[0].length)).trim();
  return m;
}

// Zdejmuje znaczniki powtórzeń z wiersza i zapisuje je jako line.rep / section.repeats. Zwraca false, gdy wiersz był samym znacznikiem.
function applyRepeats(line, section) {
  const index = section.lines.length;
  const opened = Boolean(stripLine(line, REP_OPEN, true));
  let paren = null, close = null;
  for (let pass = 0; pass < 2; pass++) {
    if (!paren) { const m = stripLine(line, REP_PAREN, false); if (m) { paren = repCount(m); continue; } }
    if (!close) {
      const m = REP_CLOSE.exec(line.t);
      // Samo "/" bez liczby zamyka tylko otwartą klamrę (inaczej to zwykły ukośnik w tekście).
      // „Dzisiaj jest dzień, /x2 który dał nam Pan, /x2” — końcowe /x2 też zamyka frazę, a nie cały wiersz.
      const phrase = m && !opened && section.repOpen == null && hasPhrase(line.t.slice(0, m.index));
      if (m && !phrase && (m[1] || m[2] || opened || section.repOpen != null)) { stripLine(line, REP_CLOSE, false); close = repCount(m); continue; }
    }
    break;
  }
  const empty = !line.t && !line.r && !line.i;
  const addBlock = (from, to, n) => { if (to >= from) (section.repeats ??= []).push({ from, to, n }); };
  if (close != null) {
    if (opened) { if (paren) { addBlock(index, index, close); line.rep = paren; } else line.rep = close; }
    else if (section.repOpen != null) { addBlock(section.repOpen, empty ? index - 1 : index, close); section.repOpen = null; if (paren) line.rep = paren; }
    else if (paren) { addBlock(index, index, close); line.rep = paren; }
    else if (empty && index > 0) section.lines[index - 1].rep = close;
    else line.rep = close;
  } else if (empty) {
    if (opened) section.repOpen = index;
    else if (paren && index > 0) section.lines[index - 1].rep = paren;
  } else {
    if (opened) {
      // "/ fraza /x2 dalszy tekst" — powtórzenie frazy w środku wiersza, a nie początek klamry.
      if (!hasPhrase(line.t)) section.repOpen = index;
    }
    if (paren) line.rep = paren;
  }
  return !empty;
}

export function parseFrontmatter(lines, warn) {
  if (lines[0]?.trim() !== '---') { warn('brak nagłówka pliku (---) z polem name'); return null; }
  const data = {};
  let i = 1;
  for (; i < lines.length && lines[i].trim() !== '---'; i++) {
    const m = /^([\p{L}-]+)\s*:\s*(.*)$/u.exec(lines[i]);
    if (!m) { if (lines[i].trim()) warn(`nagłówek, linia ${i + 1}: nieznany zapis „${lines[i].trim()}”`); continue; }
    const key = BOOK_KEYS[m[1].toLowerCase()];
    if (!key) { warn(`nagłówek, linia ${i + 1}: nieznane pole „${m[1]}”`); continue; }
    data[key] = m[2].trim();
  }
  if (i >= lines.length) { warn('nagłówek pliku nie jest zamknięty (---)'); return null; }
  return { data, next: i + 1 };
}

export function parseBook(source, file) {
  const warnings = [];
  const label = basename(file);
  const warn = message => warnings.push(`${label}: ${message}`);
  const lines = source.replace(/^﻿/, '').split(/\r?\n/);
  const front = parseFrontmatter(lines, warn);
  if (!front) return { book: null, songs: [], warnings };
  const { data } = front;
  if (!data.name) { warn('brak pola name w nagłówku'); return { book: null, songs: [], warnings }; }
  const id = data.id ? slug(data.id) : slug(basename(file).replace(/\.[^.]+$/, ''));
  if (!id) { warn('nie da się ustalić identyfikatora (pole id)'); return { book: null, songs: [], warnings }; }
  let priority = null;
  if (data.priority !== undefined && data.priority !== '') {
    priority = Number(data.priority.replace(',', '.'));
    if (!Number.isFinite(priority)) { warn(`priorytet „${data.priority}” nie jest liczbą — pomijam`); priority = null; }
  }
  const book = { id, name: data.name, subtitle: data.subtitle || '', url: data.url || '', priority, file: label };

  const songs = [];
  const numbers = new Set();
  let song = null, section = null, pending = null, zone = 'meta', state = null, autoNumber = 0;

  const pushLine = line => { if (applyRepeats(line, section)) section.lines.push(line); };
  const flushPending = () => {
    if (pending == null) return;
    const chords = pending.trim().split(/\s+/).filter(Boolean);
    if (chords.length) { if (!section) openSection('Tekst'); section.lines.push({ t: '', i: chords }); }
    pending = null;
  };
  const openSection = marker => {
    section = describeSection(marker, state);
    if (marker === 'Tekst') { section.k = 'X'; section.label = 'Tekst'; }
    song.sections.push(section);
  };
  const finishSong = () => {
    if (!song) return;
    flushPending();
    for (const s of song.sections) delete s.repOpen;
    song.sections = song.sections.filter(s => s.lines.length);
    if (!song.sections.length) warn(`„${song.number}. ${song.title}” nie ma tekstu — pomijam`);
    else if (numbers.has(song.number)) warn(`powtórzony numer ${song.number} („${song.title}”) — pomijam`);
    else { numbers.add(song.number); songs.push(finalize(song)); }
    song = null; section = null;
  };
  const finalize = s => {
    const out = { id: `${book.id}:${s.number}`, source: book.id, number: s.number, title: s.title, url: s.meta.url || book.url, sections: s.sections };
    if (s.meta.author) out.author = s.meta.author;
    if (s.meta.capo) out.capo = s.meta.capo;
    if (s.meta.note) out.note = s.meta.note;
    if (s.meta.page) out.page = s.meta.page;
    if (s.meta.theme) out.theme = s.meta.theme;
    if (s.meta.bibleRef || s.meta.bibleText) out.bible = { ref: s.meta.bibleRef, text: s.meta.bibleText, url: s.meta.bibleUrl };
    return out;
  };

  for (let n = front.next; n < lines.length; n++) {
    const raw = lines[n].replace(/\s+$/, '');
    const trimmed = raw.trim();
    const header = /^##\s+(.*)$/.exec(raw);
    if (header) {
      finishSong();
      const parsed = /^([^\s.]+)\.\s+(.+)$/.exec(header[1].trim());
      const number = parsed ? parsed[1] : String(++autoNumber);
      if (parsed && /^\d+$/.test(parsed[1])) autoNumber = Math.max(autoNumber, Number(parsed[1]));
      song = { number, title: (parsed ? parsed[2] : header[1]).trim(), meta: {}, sections: [] };
      zone = 'meta'; state = { lastVerse: 0 };
      continue;
    }
    if (!song) continue;
    if (!trimmed) { flushPending(); continue; }
    if (trimmed.startsWith(';') || /^-{3,}$/.test(trimmed)) continue;
    if (zone === 'meta') {
      const m = /^([\p{L}-]+)\s*:\s*(.*)$/u.exec(trimmed);
      const key = m && SONG_KEYS[m[1].toLowerCase()];
      if (key) { song.meta[key] = m[2].trim(); continue; }
    }
    const marker = /^\[([^\]]+)\]$/.exec(trimmed);
    if (marker) { flushPending(); openSection(marker[1]); zone = 'body'; continue; }
    zone = 'body';
    if (!section) openSection('Tekst');
    if (raw.startsWith('.')) { flushPending(); pending = raw.slice(1); continue; }
    const escaped = raw.startsWith('\\');
    const content = escaped ? raw.slice(1) : raw;
    if (pending != null) {
      let line, hadChords = false;
      if (content.includes('||')) {
        const parsed = parseChordLine(content, warn, n + 1);
        hadChords = Boolean(parsed.r || parsed.a || parsed.i);
        line = { t: parsed.t ?? '' };
      } else {
        // Jak w OpenSong: pierwsza kolumna jest zarezerwowana ('.' w linii akordów, spacja w linii tekstu).
        let lyric = content.replace(/\s+$/, '');
        if (lyric.startsWith(' ')) lyric = lyric.slice(1);
        line = { t: lyric.trim() };
        if (!pending.trim()) { pushLine(line); pending = null; continue; }
        line.a = aboveSegments(pending, lyric);
        pushLine(line); pending = null; continue;
      }
      if (!pending.trim()) { pushLine(line); pending = null; continue; }
      line.a = aboveSegments(pending, line.t);
      if (hadChords) warn(`linia ${n + 1}: akordy nad tekstem i w linii naraz — akordy z linii pomijam`);
      pushLine(line);
      pending = null;
      continue;
    }
    const parsed = parseChordLine(content, warn, n + 1);
    if (parsed.i) section.lines.push({ t: '', i: parsed.i });
    else if (parsed.t) {
      if (parsed.a) pushLine({ t: parsed.t, a: parsed.a });
      else if (parsed.r) pushLine({ t: parsed.t, r: parsed.r });
      else pushLine({ t: parsed.t });
    }
  }
  finishSong();
  return { book, songs, warnings };
}

export function orderBooks(books) {
  return [...books].sort((a, b) => {
    const pa = a.priority, pb = b.priority;
    if (pa != null && pb != null && pa !== pb) return pa - pb;
    if (pa != null && pb == null) return -1;
    if (pa == null && pb != null) return 1;
    return a.name.localeCompare(b.name, 'pl', { sensitivity: 'base' }) || a.id.localeCompare(b.id);
  });
}

export const isBookFile = name => /\.md$/i.test(name) && !name.startsWith('_') && !name.startsWith('.') && name.toLowerCase() !== 'readme.md';

export function buildLibrary(entries) {
  const warnings = [];
  const books = [];
  const songs = [];
  const used = new Set();
  for (const { file, source } of entries) {
    const parsed = parseBook(source, file);
    warnings.push(...parsed.warnings);
    if (!parsed.book) continue;
    if (used.has(parsed.book.id)) { warnings.push(`${basename(file)}: identyfikator „${parsed.book.id}” już istnieje — pomijam plik`); continue; }
    used.add(parsed.book.id);
    books.push({ ...parsed.book, count: parsed.songs.length, songs: parsed.songs });
  }
  const ordered = orderBooks(books);
  for (const b of ordered) { songs.push(...b.songs); delete b.songs; }
  return { books: ordered, songs, warnings };
}
