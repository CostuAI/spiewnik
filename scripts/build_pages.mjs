// Buduje statyczną wersję na GitHub Pages: public/ + wygenerowany catalog.json + config.js.
// Użycie: node scripts/build_pages.mjs [katalog_wyjściowy] (domyślnie _site).
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLibrary } from '../public/parser.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(root, process.argv[2] || '_site');
const publicDir = path.join(root, 'public');
const booksDir = process.env.BOOKS_DIR ? path.resolve(process.env.BOOKS_DIR) : path.join(root, 'books');

const isBookFile = name => /\.md$/i.test(name) && !name.startsWith('_') && !name.startsWith('.') && name.toLowerCase() !== 'readme.md';
const files = (await readdir(booksDir)).filter(isBookFile).sort();
const entries = await Promise.all(files.map(async file => ({ file, source: await readFile(path.join(booksDir, file), 'utf8') })));
const library = buildLibrary(entries);
if (!library.books.length || !library.songs.length) throw new Error('Brak poprawnych śpiewników do zbudowania.');
for (const warning of library.warnings) console.warn('[śpiewnik]', warning);

const repository = process.env.GITHUB_REPOSITORY || 'CostuAI/spiewnik-test';
const [owner, name] = repository.split('/');
if (!owner || !name) throw new Error(`Nieprawidłowa nazwa repozytorium: ${repository}`);
const branch = process.env.GITHUB_PAGES_BRANCH || process.env.GITHUB_REF_NAME || 'main';
const config = { mode: 'static', repo: { owner, name, branch }, catalogUrl: './catalog.json' };
const catalog = { updatedAt: new Date().toISOString(), ...library };

await rm(outDir, { recursive: true, force: true });
await mkdir(path.dirname(outDir), { recursive: true });
await cp(publicDir, outDir, { recursive: true });
await writeFile(path.join(outDir, 'config.js'), `window.SPIEWNIK_CONFIG = ${JSON.stringify(config)};\n`, 'utf8');
await writeFile(path.join(outDir, 'catalog.json'), JSON.stringify(catalog), 'utf8');
await writeFile(path.join(outDir, '.nojekyll'), '', 'utf8');

console.log(`GitHub Pages: ${path.relative(root, outDir) || '.'} — ${library.books.length} śpiewników, ${library.songs.length} pieśni, ostrzeżeń: ${library.warnings.length}`);
