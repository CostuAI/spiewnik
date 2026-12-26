#!/usr/bin/env python3
"""Import trzech źródeł. Surowe pliki są buforowane; błędy blokują publikację."""
import concurrent.futures
import html
import json
import re
import subprocess
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin

import requests

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / 'data/raw'
DRIVE = 'https://drive.google.com/file/d/10348sTp1xcLkd5ggH5arh4DqgWF1EcL_/view'
KECH = 'https://kech-bydgoszcz.pl/index.php/wiara/teksty-piesni?view=article&id=26'


def get(url, path):
    if path.exists():
        return path.read_text(encoding='utf-8')
    for attempt in range(4):
        try:
            r = requests.get(url, timeout=60, headers={'User-Agent': 'Spiewnik-local/1.0 (personal songbook importer)'})
            r.raise_for_status()
            text = r.content.decode('utf-8-sig')
            path.write_text(text, encoding='utf-8')
            return text
        except requests.RequestException:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))


def plain(text):
    return html.unescape(re.sub('<[^>]+>', '', text)).replace('\xa0', ' ').strip()


def norm(text):
    return ''.join(c for c in unicodedata.normalize('NFD', text.lower().replace('ł', 'l')) if c.isalnum())


def clean_body(text):
    text = text.replace('\r', '').replace('\x08', '').replace('\xa0', ' ')
    return re.sub(r'\n[ \t]*\n(?:[ \t]*\n)+', '\n\n', '\n'.join(x.rstrip() for x in text.splitlines())).strip()


def record(source, number, title, body, url, **extra):
    assert title and body, (source, number, title)
    return dict(id=f'{source}:{number}', source=source, number=str(number), title=title.strip(), body=clean_body(body), url=url, **extra)


def import_pdf():
    pdf = RAW / 'moj-spiewnik.pdf'
    if not pdf.exists():
        r = requests.get('https://drive.google.com/uc?export=download&id=10348sTp1xcLkd5ggH5arh4DqgWF1EcL_', timeout=120)
        r.raise_for_status()
        assert r.content.startswith(b'%PDF'), 'Dysk Google nie zwrócił PDF'
        pdf.write_bytes(r.content)
    subprocess.run(['pdftotext', '-layout', str(pdf), str(RAW / 'moj-spiewnik.txt')], check=True)
    text = (RAW / 'moj-spiewnik.txt').read_text().replace('\f', '\n\f\n')
    # Spis treści ma separator U+0008, którego nie mają nagłówki tekstów.
    toc = re.findall(r'^(\d+)\. (.*?)\x08\s*(\d+)\s*$', text, re.M)
    assert len(toc) == 281, f'Nieoczekiwany spis treści: {len(toc)}'
    last_toc = list(re.finditer(r'^281\. .*\x08[^\n]*', text, re.M))[-1]
    content = text[last_toc.end():]
    # Usuń wyłącznie stopki stron; zachowaj zwrotki, refreny i akordy.
    pages = content.split('\f')
    content = '\n\n'.join(re.sub(r'\n[ \t]*\d+[ \t]*\s*$', '', p) for p in pages)
    positions = []
    cursor = 0
    for number, title, page in toc:
        candidates = list(re.finditer(rf'^{number}\. (.+)$', content[cursor:], re.M))
        match = next((m for m in candidates if norm(m[1]).startswith(norm(title)[:18]) or norm(title).startswith(norm(m[1]))), None)
        assert match, f'Nie znaleziono nagłówka {number}: {title}'
        start, end = cursor + match.start(), cursor + match.end()
        positions.append((start, end, number, title, page))
        cursor = end
    songs = []
    for i, (start, end, number, title, page) in enumerate(positions):
        body = content[end:positions[i + 1][0] if i + 1 < len(positions) else len(content)]
        songs.append(record('moj', number, title, body, DRIVE, page=int(page)))
    return songs


def import_roxroth():
    data = json.loads(get('https://spiewnik.roxroth.pl/api/songs', RAW / 'roxroth.json'))
    return [record('roxroth', s['number'], s['title'], s['body'], 'https://spiewnik.roxroth.pl/#' + s['number'], bible=s.get('bible')) for s in data['songs']]


def import_kech():
    index = get(KECH, RAW / 'kech-index.html')
    links = re.findall(r'<a href="(/_zbor/piesni/[^"]+)">([^<]+)</a>', index)
    assert len(links) > 800, len(links)
    cache = RAW / 'kech'
    cache.mkdir(exist_ok=True)

    def one(item):
        href, caption = item
        caption = plain(caption)
        number, title = caption.split('. ', 1)
        url = urljoin(KECH, html.unescape(href))
        page = get(url, cache / (number + '.html'))
        parts = re.findall(r'<div class="(heading|lyrics)">(.*?)</div>', page, re.S)
        assert parts, url
        body = '\n'.join(('\n' + plain(t) + '\n') if kind == 'heading' else plain(t) for kind, t in parts)
        time.sleep(.15)
        return record('pielgrzyma', number, title, body, url)

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        songs = list(pool.map(one, links))
    return songs


def main():
    RAW.mkdir(parents=True, exist_ok=True)
    songs = []
    for importer in (import_pdf, import_roxroth, import_kech):
        batch = importer()
        print(f'{importer.__name__}: {len(batch)}', flush=True)
        songs.extend(batch)
    assert len({s['id'] for s in songs}) == len(songs), 'Powtórzone identyfikatory'
    books = [
        dict(id='moj', name='Śpiewnik Płocki', subtitle='Płock · czerwiec 2026', url=DRIVE, primary=True),
        dict(id='roxroth', name='Śpiewnik Roxroth', subtitle='Pieśni uwielbienia · roxroth.pl', url='https://spiewnik.roxroth.pl', primary=False),
        dict(id='pielgrzyma', name='Śpiewnik Pielgrzyma', subtitle='Teksty · KECh Bydgoszcz', url=KECH, primary=False),
    ]
    for b in books:
        b['count'] = sum(s['source'] == b['id'] for s in songs)
    output = dict(schemaVersion=1, importedAt=datetime.now(timezone.utc).isoformat(), books=books, songs=songs)
    destination = ROOT / 'data/import-catalog.json'
    temporary = destination.with_suffix('.tmp')
    temporary.write_text(json.dumps(output, ensure_ascii=False), encoding='utf-8')
    temporary.replace(destination)
    print(f'Zapisano {len(songs)} pieśni: {destination}', flush=True)


if __name__ == '__main__':
    main()
