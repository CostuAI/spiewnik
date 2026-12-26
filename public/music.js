export function normalize(text) {
  return String(text ?? '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const PITCHES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, H: 11, B: 10 };
const NAMES = ['C', 'Cis', 'D', 'Dis', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'B', 'H'];
const ACCIDENTAL = { is: 1, '#': 1, es: -1, b: -1, '': 0 };
const ROOT = '[A-Ha-h](?:is|es|#|b)?';
const CHORD = new RegExp(`^([(\\[/]*)(${ROOT})([^/)\\]]*)(?:/(${ROOT}))?([)\\]]*)$`);

function shiftRoot(root, shift) {
  const m = /^([A-Ha-h])(is|es|#|b)?$/.exec(root);
  const pitch = PITCHES[m[1].toUpperCase()] + ACCIDENTAL[m[2] ?? ''];
  const name = NAMES[(((pitch + shift) % 12) + 12) % 12];
  return m[1] === m[1].toLowerCase() ? name.toLowerCase() : name;
}

// Przesuwa akord o `shift` półtonów (zapis polski: H, B, cis, fis). Zapisy niebędące akordem zostają bez zmian.
export function transpose(chord, shift) {
  if (!shift) return chord;
  const m = CHORD.exec(chord);
  if (!m) return chord;
  const [, open, root, suffix, bass, close] = m;
  return open + shiftRoot(root, shift) + suffix + (bass ? '/' + shiftRoot(bass, shift) : '') + close;
}

export function lineText(line) { return line.t ?? ''; }

export function songSearchText(song) {
  const lines = song.sections.flatMap(section => section.lines.map(lineText));
  return normalize(`${song.number} ${Number(song.number) || ''} ${song.title} ${lines.join(' ')}`);
}

export function searchSongs(songs, query, enabled, favorites, onlyFavorites, sort) {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  return songs.filter(s => enabled.includes(s.source) && (!onlyFavorites || favorites.includes(s.id)) && words.every(w => s.search.includes(w)))
    .sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title, 'pl') : a.number.localeCompare(b.number, 'pl', { numeric: true }));
}
