// Wycinanie i podmiana bloku pojedynczej pieśni w pliku .md (serwer i edytor w przeglądarce).
// Czysty moduł ESM: działa w Node i w przeglądarce (GitHub Pages).
import { parseBook } from './parser.js';

function songHeaders(lines) {
  const headers = [];
  let auto = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = /^##\s+(.*)$/.exec(lines[i].replace(/\s+$/, ''));
    if (!m) continue;
    const parsed = /^([^\s.]+)\.\s+(.+)$/.exec(m[1].trim());
    if (!parsed) auto++;
    else if (/^\d+$/.test(parsed[1])) auto = Math.max(auto, Number(parsed[1]));
    headers.push({ index: i, number: parsed ? parsed[1] : String(auto) });
  }
  return headers;
}

export function extractSongBlock(source, number) {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const headers = songHeaders(lines);
  const pos = headers.findIndex(h => h.number === String(number));
  if (pos < 0) throw Object.assign(new Error(`Nie znaleziono pieśni numer ${number} w pliku.`), { status: 404 });
  const header = headers[pos];
  const end = pos + 1 < headers.length ? headers[pos + 1].index : lines.length;
  return {
    markdown: lines.slice(header.index, end).join(eol).replace(/\s+$/, ''),
    start: header.index,
    end
  };
}

export function replaceSongBlock(source, number, markdown) {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const headers = songHeaders(lines);
  const pos = headers.findIndex(h => h.number === String(number));
  if (pos < 0) throw Object.assign(new Error(`Nie znaleziono pieśni numer ${number} w pliku.`), { status: 404 });
  const header = headers[pos];
  const end = pos + 1 < headers.length ? headers[pos + 1].index : lines.length;
  const blockLines = markdown.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').split('\n');
  while (blockLines.length && !blockLines[0].trim()) blockLines.shift();
  while (blockLines.length && !blockLines[blockLines.length - 1].trim()) blockLines.pop();
  if (!blockLines.length) throw Object.assign(new Error('Treść pieśni nie może być pusta.'), { status: 400 });
  const first = blockLines[0].replace(/\s+$/, '');
  const m = /^##\s+(.*)$/.exec(first);
  if (!m) throw Object.assign(new Error('Pierwsza linia pieśni musi być nagłówkiem „## numer. Tytuł”.'), { status: 400 });
  const parsed = /^([^\s.]+)\.\s+(.+)$/.exec(m[1].trim());
  if (!parsed || parsed[1] !== String(number)) {
    throw Object.assign(new Error(`Nagłówek pieśni musi zaczynać się od „## ${number}. Tytuł” — nie zmieniaj numeru pieśni.`), { status: 400 });
  }
  // Sprawdzamy, czy blok zawiera dokładnie jedną poprawną pieśń i nie zawiera kolejnego nagłówka pieśni.
  if (songHeaders(blockLines).length !== 1) {
    throw Object.assign(new Error('Blok może zawierać tylko jedną pieśń (jeden nagłówek „## numer. Tytuł”).'), { status: 400 });
  }
  const probe = parseBook(`---\nname: Test\n---\n${blockLines.join('\n')}\n`, 'test.md');
  if (probe.warnings.length || probe.songs.length !== 1 || probe.songs[0].number !== String(number)) {
    const reason = probe.warnings.join('; ') || 'pieśń nie ma poprawnej treści';
    throw Object.assign(new Error(`Nie można zapisać pieśni: ${reason}`), { status: 400 });
  }
  const before = lines.slice(0, header.index);
  const after = lines.slice(end);
  while (after.length && !after[0].trim() && after.length > 1) after.shift();
  const next = [...before, ...blockLines];
  if (after.some(line => line.trim())) next.push('', ...after);
  const joined = next.join(eol);
  return joined.endsWith(eol) ? joined : joined + eol;
}
