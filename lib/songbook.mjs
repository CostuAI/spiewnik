// Wczytywanie plików śpiewników z katalogu books/ (parser jest współdzielony z przeglądarką).
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { isBookFile, buildLibrary } from '../public/parser.js';

export { basename, slug, parseFrontmatter, parseBook, orderBooks, isBookFile, buildLibrary } from '../public/parser.js';

export async function listBookFiles(dir) {
  return (await readdir(dir)).filter(isBookFile).sort();
}

export async function loadLibrary(dir) {
  const entries = [];
  for (const name of await listBookFiles(dir)) entries.push({ file: name, source: await readFile(path.join(dir, name), 'utf8') });
  return buildLibrary(entries);
}
