import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLibrary, listBookFiles, parseBook } from './lib/songbook.mjs';
import { extractSongBlock, replaceSongBlock } from './lib/editor.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const booksDir = path.resolve(process.env.BOOKS_DIR || path.join(root, 'books'));
const port = Number(process.env.PORT || 5180);
const host = process.env.HOST || '0.0.0.0';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf' };
// Hasło do edycji plików .md ze strony (można zmienić zmienną środowiskową EDITOR_PASSWORD).
const editorPassword = process.env.EDITOR_PASSWORD || 'spiewaj';
const secretDigest = value => createHash('sha256').update(String(value), 'utf8').digest();
const passwordOk = value => typeof value === 'string' && timingSafeEqual(secretDigest(value), secretDigest(editorPassword));

async function readJson(req, limit = 300 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Zbyt duże żądanie.'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('Nieprawidłowy format żądania.'), { status: 400 }); }
}
function sendJson(res, status, data) {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, { 'Content-Type': mime['.json'], 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}

// Katalog jest budowany z plików books/*.md; przebudowa tylko gdy zmieni się któryś plik (nazwa, rozmiar, czas).
let cache = { signature: null, body: null, gzip: null, etag: null, library: null };
async function catalog() {
  const files = await listBookFiles(booksDir);
  const stats = await Promise.all(files.map(async name => [name, await stat(path.join(booksDir, name))]));
  const signature = stats.map(([name, s]) => `${name}:${s.size}:${s.mtimeMs}`).join('|');
  if (signature === cache.signature) return cache;
  const entries = await Promise.all(files.map(async name => ({ file: name, source: await readFile(path.join(booksDir, name), 'utf8') })));
  const library = buildLibrary(entries);
  for (const warning of library.warnings) console.warn('[śpiewnik]', warning);
  const updatedAt = new Date(Math.max(0, ...stats.map(([, s]) => s.mtimeMs))).toISOString();
  const body = Buffer.from(JSON.stringify({ updatedAt, ...library }));
  cache = { signature, body, gzip: gzipSync(body), etag: `W/"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`, library };
  console.log(`[śpiewnik] wczytano ${library.books.length} śpiewników, ${library.songs.length} pieśni`);
  return cache;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (!['POST', 'PUT'].includes(req.method)) { sendJson(res, 405, { error: 'Niedozwolona metoda.' }); return; }
      const data = await readJson(req);
      if (!passwordOk(data.password)) { sendJson(res, 401, { error: 'Nieprawidłowe hasło.' }); return; }
      if (url.pathname === '/api/editor/preview') {
        const markdown = String(data.markdown ?? '').replace(/\r\n?/g, '\n').trim();
        const probe = parseBook(`---\nname: Podgląd\n---\n${markdown}\n`, 'podglad.md');
        if (!markdown) probe.warnings.unshift('Pusty tekst pieśni.');
        else if (probe.songs.length > 1) probe.warnings.unshift('Blok zawiera więcej niż jedną pieśń — zapis odrzuci taki tekst.');
        sendJson(res, 200, { song: probe.songs[0] ?? null, warnings: probe.warnings });
        return;
      }
      if (url.pathname === '/api/editor/open' || url.pathname === '/api/editor/song') {
        const dataCatalog = await catalog();
        const book = dataCatalog.library.books.find(b => b.id === data.book);
        if (!book) { sendJson(res, 404, { error: 'Nie znaleziono śpiewnika.' }); return; }
        const file = path.join(booksDir, book.file);
        if (url.pathname === '/api/editor/open') {
          const source = await readFile(file, 'utf8');
          try {
            const block = extractSongBlock(source, data.number);
            sendJson(res, 200, { file: book.file, book: book.name, number: String(data.number), markdown: block.markdown });
          } catch (error) { sendJson(res, error.status || 500, { error: error.message }); }
          return;
        }
        const source = await readFile(file, 'utf8');
        let nextSource;
        try { nextSource = replaceSongBlock(source, data.number, String(data.markdown ?? '')); }
        catch (error) { sendJson(res, error.status || 400, { error: error.message }); return; }
        const parsed = parseBook(nextSource, book.file);
        if (!parsed.book) { sendJson(res, 400, { error: 'Nie można zapisać: ' + (parsed.warnings[0] || 'uszkodzony nagłówek pliku') }); return; }
        // Zapis atomowy: najpierw plik tymczasowy w tym samym katalogu, potem podmiana.
        const tmp = path.join(booksDir, `.${book.file}.${process.pid}.${Date.now()}.tmp`);
        await writeFile(tmp, nextSource, 'utf8');
        await rename(tmp, file);
        cache = { signature: null, body: null, gzip: null, etag: null, library: null };
        sendJson(res, 200, { ok: true, warnings: parsed.warnings });
        return;
      }
      sendJson(res, 404, { error: 'Nie znaleziono polecenia.' }); return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': mime['.json'] });
      res.end(JSON.stringify({ ok: true })); return;
    }
    if (url.pathname === '/catalog.json') {
      const data = await catalog();
      res.setHeader('ETag', data.etag);
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Vary', 'Accept-Encoding');
      if (req.headers['if-none-match'] === data.etag) { res.writeHead(304); res.end(); return; }
      const zipped = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      const payload = zipped ? data.gzip : data.body;
      const headers = { 'Content-Type': mime['.json'], 'Content-Length': payload.length };
      if (zipped) headers['Content-Encoding'] = 'gzip';
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : payload); return;
    }
    const pathname = decodeURIComponent(url.pathname);
    const file = pathname === '/moj-spiewnik.pdf' ? path.join(root, 'data/raw/moj-spiewnik.pdf') : path.resolve(root, 'public', '.' + (pathname === '/' ? '/index.html' : pathname));
    if (pathname !== '/moj-spiewnik.pdf' && !file.startsWith(path.join(root, 'public') + path.sep)) {
      res.writeHead(403); res.end(); return;
    }
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    const etag = `W/"${info.size}-${info.mtimeMs}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    if (req.headers['if-none-match'] === etag) { res.writeHead(304); res.end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Content-Length': info.size });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch (error) {
    if (req.url?.startsWith('/api/')) {
      if (!res.headersSent) sendJson(res, error.status || 500, { error: error.status ? error.message : 'Błąd serwera.' });
      else res.end();
    } else if (error.code === 'ENOENT' || error.message === 'not a file') {
      if (!res.headersSent) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Nie znaleziono pliku.'); }
    } else {
      console.error('[śpiewnik]', error);
      if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Błąd wczytywania śpiewników.'); }
    }
  }
});
server.listen(port, host, () => console.log(`Śpiewnik: http://${host}:${port} (śpiewniki: ${booksDir})`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
