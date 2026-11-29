import hashlib
import html
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen

OUT = Path(__file__).resolve().parent
ROOT = OUT.parent
RECOVERY = ROOT / 'review-run-20261122' / '87-muse-source-recovery'
BASE = ROOT / 'development-knowledge-wave9-20261129'
KB = BASE / '知识库' / '整理后的知识库' / '农用拖拉机知识库'
VIEWER = 'https://techinfo-omview.apps-prod-vpn.us.e06.c01.johndeerecloud.com/omview/'
CDN = 'https://d2at55i8vn7oz8.cloudfront.net/content/manuals/manualbooks/'
MODELS = {
    'omal234820': ['6R 110', '6R 120', '6R 130', '6R 140', '6R 150'],
    'omal225926': ['6110R', '6120R', '6130R', '6135R'],
    'omal225936': ['6145R', '6155R', '6175R', '6195R', '6215R'],
}
FOREWORDS = {
    'omal234820': '09001faa80019145',
    'omal225926': '09001faa82fd404e',
    'omal225936': '09001faa82fd404e',
}


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def sha256(raw):
    return hashlib.sha256(raw).hexdigest()


def official_fetch(url):
    with urlopen(Request(url, headers={'X-User-Agent': 'omview'} if 'omtoc?' in url else {}), timeout=15) as response:
        if response.status != 200:
            raise ValueError(f'{response.status}: {url}')
        return response.read()


def safe_text(raw):
    return ' '.join(html.unescape(re.sub('<[^>]+>', ' ', raw)).split())


def is_indexed(model, entry):
    entry_models = entry.get('models') or [entry.get('model') or '']
    normalize = lambda token: re.sub('[^0-9A-Z]', '', token.upper())
    return normalize(model) in {normalize(token) for token in entry_models}


publications = {book: read_json(RECOVERY / f'{book}-toc.json')['publication'] for book in MODELS}
registry = {
    row['publication'].lower(): row
    for row in read_json(RECOVERY / 'sources.json')
    if row.get('publication', '').lower() in MODELS
}
chapter_index = {
    (item['book'], item['part_id']): item
    for item in read_json(RECOVERY / 'top-three-troubleshooting-chapters.json')
}
row_index = read_json(RECOVERY / 'troubleshooting-original-row-index.json')
row_hashes = {
    (chapter['book'], chapter['part_id'], row['row']): row['row_sha256']
    for chapter in row_index['chapters']
    for table in chapter['tables']
    for row in table['rows']
    if table['table'] == 1
}
selections = read_json(OUT / 'selection.json')
supplements = read_json(OUT / 'supplements.json')
targets = {
    (book, part)
    for item in selections + supplements
    for book, part, _ in item['refs']
}
targets.update(FOREWORDS.items())


def chapter_evidence(target):
    book, part = target
    publication = publications[book]
    section, block = next(
        (section, block)
        for section in publication['sections']
        for block in section['blocks']
        if block['id'] == part
    )
    href = f'{CDN}{book}/{block["ref"]}'
    raw = official_fetch(href)
    content = raw.decode('utf-8')
    digest = sha256(raw)
    current = chapter_index.get((book, part))
    if current:
        assert current['sha256'] == digest, target
        assert sha256((RECOVERY / book / f'{part}.html').read_bytes()) == digest, target
    revision = re.findall(r'[A-Z0-9]+(?:,[A-Z0-9]+)+-19-\d{8}', safe_text(content))
    assert revision, target
    return target, {
        'publication': book.upper(),
        'section': section['label'],
        'chapter': block['head'],
        'revision': revision[-1],
        'part_id': part,
        'href': f'{VIEWER}{book}/{part}',
        'raw_html_url': href,
        'raw_html_sha256': digest,
        'recovery_snapshot_matched': current is not None,
    }


def edition_evidence(book):
    publication = publications[book]
    source = registry[book]
    current = json.loads(official_fetch(source['toc_url']))['publication']
    assert current['alias'] == publication['alias'], book
    for model in MODELS[book]:
        assert model in publication['alias'], book
    return book, {
        'manual_id': book.upper(),
        'source_id': source['source_id'],
        'models': MODELS[book],
        'official_toc_url': source['toc_url'],
        'official_alias': current['alias'],
        'online_snapshot_publishdate': current['publishdate'],
        'foreword': chapters[(book, FOREWORDS[book])],
        'cover_status': '核对原厂公开电子版标题与前言；对应纸本封面及印刷页脚待核',
    }


with ThreadPoolExecutor(max_workers=8) as executor:
    chapters = dict(executor.map(chapter_evidence, sorted(targets)))
    editions = dict(executor.map(edition_evidence, MODELS))

entries = [json.loads(line) for line in (KB / 'entries.jsonl').read_text().splitlines() if line]
base_revision = subprocess.check_output(['git', '-C', str(BASE), 'rev-parse', 'HEAD'], text=True).strip()
same_models = [e['entry_id'] for e in entries if any(is_indexed(model, e) for group in MODELS.values() for model in group)]
assert not same_models, same_models
existing_ids = {entry['entry_id'] for entry in entries}
assert not {item['entry_id'] for item in selections} & existing_ids

shared_old = [
    item for item in chapter_index.values()
    if item['book'] == 'omal225926' and item['contains_table']
]
for item in shared_old:
    counterpart = chapter_index[('omal225936', item['part_id'])]
    assert item['sha256'] == counterpart['sha256'], item['part_id']


def resolve_refs(item):
    result = []
    for book, part, row in item['refs']:
        evidence = {**chapters[(book, part)], 'source_id': editions[book]['source_id']}
        if row is not None:
            evidence.update({'table': 1, 'html_table_row': row, 'row_sha256': row_hashes[(book, part, row)]})
        result.append(evidence)
    return result


candidate_path = OUT / 'candidates.jsonl'
with candidate_path.open('w', encoding='utf-8') as file:
    for item in selections:
        book_ids = list(dict.fromkeys(book for book, _, _ in item['refs']))
        assert all(book in editions for book in book_ids)
        payload = {key: val for key, val in item.items() if key != 'refs'}
        models = [model for book in book_ids for model in editions[book]['models']]
        payload.update({
            'entry_type': '故障诊断知识',
            'brand': '约翰迪尔',
            'models': models,
            'model': ' / '.join(models),
            'sources': resolve_refs(item),
        })
        assert item['positive']['model'] in models
        file.write(json.dumps(payload, ensure_ascii=False) + '\n')

write_json(OUT / 'supplemental-evidence.json', [
    {**{key: val for key, val in item.items() if key != 'refs'}, 'sources': resolve_refs(item)}
    for item in supplements
])
write_json(OUT / 'receipt.json', {
    'wave9_revision': base_revision,
    'wave9_indexed_tractor_entries_compared': len(entries),
    'wave9_exact_model_matches': same_models,
    'source_input_summary': row_index['summary'],
    'older_books_byte_identical_chapters': [item['part_id'] for item in shared_old],
    'editions': editions,
    'live_manufacturer_html_chapters_verified': len(chapters),
    'positive_fixtures': len(selections),
    'negative_fixtures': len(selections),
    'review_candidates': len(selections),
    'supplemental_topics': len(supplements),
    'product_entries_added': 0,
})
print(f'{len(selections)} candidates, {len(supplements)} supplemental topics, '
      f'{len(chapters)} live manufacturer chapters, {len(entries)} wave9 entries compared')
