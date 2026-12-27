"""Publish the aggregate and page-level status of a reviewed manual ledger."""

import argparse
from datetime import datetime
from hashlib import sha256
from pathlib import Path
import json
import re
import sqlite3
from zoneinfo import ZoneInfo


COLLECTION_DIR = Path(__file__).resolve().parents[1] / (
    '知识库/整理后的知识库/农用拖拉机知识库/采集记录'
)
STATES = ('原文已分段', 'OCR已分段待看图', '待识别图文', '文字层待校正')


def read_verified_splits(path):
    if not path:
        return {}
    records = json.loads(path.read_text(encoding='utf-8'))
    verified = {}
    for row in records:
        key = (row['sha256'], row['physical_page'])
        ids = row['draft_entry_ids']
        if (not re.fullmatch(r'[a-f0-9]{64}', key[0]) or type(key[1]) is not int or key[1] < 1 or
                not ids or not all(re.fullmatch(r'KB-[A-Z0-9-]+', item) for item in ids) or
                len(set(ids)) != len(ids) or row['status'] != '全页正文已拆分，条目待人审' or
                not re.fullmatch(r'[a-f0-9]{64}', row['original_render_sha256']) or key in verified):
            raise ValueError(f'整页拆分核对记录无效：{key}')
        verified[key] = len(ids)
    return verified


def export_pages(db, verified_blank, verified_splits):
    stored_states = db.execute("SELECT value FROM metadata WHERE name='states'").fetchone()
    if not stored_states or tuple(json.loads(stored_states[0])) != STATES:
        raise ValueError('逐页台账的处理状态与导出版本不一致')
    totals = {
        'pagesWithCandidates': 0,
        'pagesAwaitingRecognition': 0,
        'pagesAwaitingTextRepair': 0,
        'pagesWithFormalCitations': 0,
        'pagesWithDraftCitations': 0,
    }
    manuals = []
    exported_blank = 0
    exported_splits = 0
    for doc_id, sha, page_count, brand, models, manual, edition in db.execute(
        'SELECT doc_id,sha256,original_pages,brand,models,manual_number,edition FROM documents ORDER BY doc_id'
    ):
        runs = []
        query = """
            SELECT physical_page, state, formal_citations, draft_citations, body_candidates
            FROM pages WHERE doc_id=? ORDER BY physical_page
        """
        for expected, row in enumerate(db.execute(query, (doc_id,)), 1):
            page, state, formal, draft, candidates = row
            if page != expected or not 0 <= state < len(STATES) or min(formal, draft, candidates) < 0:
                raise ValueError(f'台账页码或处理状态无效：{sha} 第 {page} 页')
            blank = state == 2 and (sha, page) in verified_blank
            exported_blank += blank
            status = [4 if blank else state, formal, draft]
            split_count = verified_splits.get((sha, page))
            if split_count is not None:
                if state >= 2 or formal + draft < split_count:
                    raise ValueError(f'整页核对记录缺少关联知识条目：{sha} 第 {page} 页')
                status.append(True)
                exported_splits += 1
            if runs and runs[-1][1:] == status:
                runs[-1][0] = page
            else:
                runs.append([page, *status])
            totals['pagesWithCandidates'] += bool(candidates and state < 2)
            totals['pagesAwaitingRecognition'] += state == 2
            totals['pagesAwaitingTextRepair'] += state == 3
            totals['pagesWithFormalCitations'] += bool(formal)
            totals['pagesWithDraftCitations'] += bool(draft)
        if not runs or runs[-1][0] != page_count:
            raise ValueError(f'台账缺少物理页：{sha}')
        manuals.append([sha, brand, models, manual, edition, runs])
    if exported_splits != len(verified_splits):
        raise ValueError('整页核对记录引用了台账中不存在的原件或物理页')
    return manuals, totals, exported_blank, exported_splits


# Older sources point directly at a PDF. A 来源记录.md hash must never
# identify the PDF, even when the model name and page count agree.
PDF_PAGES = re.compile(r'PDF\s*(?:物理)?\s*第?\s*(\d[\d、，,～~\-–—\s]*?)\s*页', re.I)


def physical_references(locator, page_count):
    """Count each explicit physical page once per entry, never a printed page."""
    pages = set()
    for spec in PDF_PAGES.findall(locator):
        for span in re.split(r'[、，,]', spec):
            pair = re.fullmatch(r'\s*(\d+)(?:\s*[～~\-–—]\s*(\d+))?\s*', span)
            if not pair:
                raise ValueError(f'原件页码格式不明：{span}')
            first = int(pair[1])
            last = int(pair[2] or pair[1])
            if not 1 <= first <= last <= page_count:
                raise ValueError(f'原件引用页越界：{span}')
            pages.update(range(first, last + 1))
    return pages


def direct_pdf_citations(manuals, directory=COLLECTION_DIR.parent, root=Path(__file__).resolve().parents[1]):
    """Read only formal indexes. Record (PDF SHA, physical page, entry ID) once."""
    dimensions = {book[0]: book[5][-1][0] for book in manuals}
    if len(dimensions) != len(manuals):
        raise ValueError('台账中原件摘要重复')
    refs, sources = {}, {}
    records = json.loads((directory / 'sources.json').read_text(encoding='utf-8'))
    base = (root / '知识库/原始农机说明书').resolve()
    for item in records:
        path = Path(item['path'])
        digest = item.get('sha256')
        if path.suffix.lower() != '.pdf' or digest not in dimensions:
            continue
        pdf = (root / path).resolve(strict=True)
        if base not in pdf.parents or path.is_absolute() or item.get('pdf_pages') != dimensions[digest]:
            raise ValueError(f'原件路径或页数与台账不符：{path}')
        checksum = sha256()
        with pdf.open('rb') as data:
            for block in iter(lambda: data.read(1024 * 1024), b''):
                checksum.update(block)
        if pdf.stat().st_size != item.get('bytes') or checksum.hexdigest() != digest:
            raise ValueError(f'原件与来源登记不符：{path}')
        source_id = item['source_id']
        if source_id in sources:
            raise ValueError(f'来源编号重复：{source_id}')
        sources[source_id] = digest
        refs.setdefault(digest, {})
    if not refs:
        return refs
    files = [directory / 'entries.jsonl']
    files.extend(sorted((directory / 'entries.d').glob('part-??????.jsonl')))
    for path in files:
        with path.open(encoding='utf-8') as data:
            for line in data:
                if not line.strip():
                    continue
                row = json.loads(line)
                for view in (row, *(row.get('edition_evidence') or ())):
                    digest = sources.get(view['source_id'])
                    if digest:
                        for page in physical_references(view['locator'], dimensions[digest]):
                            refs[digest].setdefault(page, set()).add(row['entry_id'])
    return refs


def reconcile_direct_pdfs(manuals, refs):
    """Fill missing citations without reducing existing counts or promoting split status."""
    new_pages = added = 0
    for book in manuals:
        cited = refs.get(book[0])
        if not cited:
            continue
        runs = []
        previous = 0
        for end, state, formal, draft, *rest in book[5]:
            for page in range(previous + 1, end + 1):
                count = len(cited.get(page, ()))
                if count and state == 4:
                    raise ValueError(f'已确认空白页存在正式引用：{book[0]} 第 {page} 页')
                # Some source ledgers may already include these links. The
                # direct PDF count is a lower bound, never an additive delta.
                actual = max(count, formal)
                new_pages += bool(actual and not formal)
                added += actual - formal
                status = [state, actual, draft, *rest]
                if runs and runs[-1][1:] == status:
                    runs[-1][0] = page
                else:
                    runs.append([page, *status])
            previous = end
        book[5] = runs
    return new_pages, added


def write_json(path, value, *, indented=False):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2 if indented else None,
                              separators=None if indented else (',', ':')) + '\n', encoding='utf-8')
    tmp.replace(path)


def read_specification_progress(path, pages):
    if not path:
        return {}
    report = json.loads(path.read_text(encoding='utf-8'))
    specification = {key: report[key] for key in ('tablePages', 'valueCells', 'scopedReviewGroups')}
    if (not all(type(value) is int and value >= 0 for value in specification.values()) or
            specification['tablePages'] > pages or
            specification['tablePages'] > specification['valueCells'] or
            specification['scopedReviewGroups'] > specification['valueCells']):
        raise ValueError('规格表候选进度不在已登记范围内')
    return {'specifications': specification}


def write_live_feed(directory, counts, index, progress, blank_count, split_count, pages, specifications):
    asset_data = (json.dumps(index, ensure_ascii=False, separators=(',', ':')) + '\n').encode()
    asset_name = f'assets/manual-page-ledger-{sha256(asset_data).hexdigest()}.json'
    independent = {key: progress['atomicCandidates'][key] for key in ('pages', 'candidates')}
    granular = {key: progress['granularCandidates'][key] for key in ('pages', 'sentences', 'terms')}
    for group in (independent, granular):
        if not all(type(value) is int and value >= 0 for value in group.values()) or group['pages'] > pages:
            raise ValueError('候选队列进度不在已登记范围内')
    artifact = directory / asset_name
    artifact.parent.mkdir(parents=True, exist_ok=True)
    temporary = artifact.with_suffix('.tmp')
    temporary.write_bytes(asset_data)
    temporary.replace(artifact)
    write_json(directory / 'knowledge-progress.json', {
        'schema': 1, 'observedAt': datetime.now(ZoneInfo('Asia/Shanghai')).isoformat(timespec='seconds'),
        'stats': counts, 'indexAsset': asset_name, 'independent': independent, 'granular': granular,
        'confirmedBlankPages': blank_count, 'fullySplitPages': split_count, **specifications,
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ledger', type=Path)
    parser.add_argument('summary', type=Path)
    parser.add_argument('--ocr-pages', type=int, required=True)
    parser.add_argument('--output-directory', type=Path)
    parser.add_argument('--live-progress', type=Path, help='本地台账进度 API 的 JSON 快照')
    parser.add_argument('--blank-report', type=Path, help='原件空白页核对记录')
    parser.add_argument('--split-report', type=Path, help='全页拆分验收记录')
    parser.add_argument('--specification-report', type=Path, help='逐项回读后的规格表候选统计')
    args = parser.parse_args()
    if args.live_progress and not args.output_directory:
        parser.error('实时进度导出需要独立的输出目录')
    verified_blank = set()
    if args.blank_report:
        blank_report = json.loads(args.blank_report.read_text(encoding='utf-8'))
        verified_blank = {(row['sha256'], row['page']) for row in blank_report['pages']
                          if row['state'] == '确认原件空白'}
    summary = json.loads(args.summary.read_text(encoding='utf-8'))
    with sqlite3.connect(f'{args.ledger.resolve().as_uri()}?mode=ro', uri=True) as db:
        db.execute('BEGIN')
        manuals, totals, exported_blank, exported_splits = export_pages(db, verified_blank, read_verified_splits(args.split_report))

    pages = sum(manual[-1][-1][0] for manual in manuals)
    if not (summary['complete'] and pages == summary['processedPages'] == summary['totalPages']
            and len(manuals) == summary['pdfFilesProcessed']):
        raise ValueError('逐页台账与处理汇总的册数或页数不一致')
    for field, label in {
        'pagesWithCandidates': '有正文候选的页',
        'pagesAwaitingRecognition': '待识别图文',
        'pagesAwaitingTextRepair': '文字层待校正',
        'pagesWithFormalCitations': '带正式条目引用页',
        'pagesWithDraftCitations': '带待审条目引用页',
    }.items():
        if totals[field] != summary['counts'][label]:
            raise ValueError(f'逐页台账与处理汇总的 {label} 不一致')
    if not 0 <= args.ocr_pages <= pages:
        raise ValueError('OCR 页数超出已登记范围')

    # Validate the original database against its own summary first. The
    # supplemental references come from the matching checkout's formal index.
    cited_pages, links = reconcile_direct_pdfs(manuals, direct_pdf_citations(manuals))
    totals['pagesWithFormalCitations'] += cited_pages
    counts_file = COLLECTION_DIR / '拖拉机手册清点.json'
    counts = json.loads(counts_file.read_text(encoding='utf-8'))
    if (counts['wholeManuals'] + counts['completeSplitManuals'] != summary['manuals']
            or counts['wholePhysicalPages'] + counts['splitPhysicalPages'] != pages):
        raise ValueError('手册清点数据与逐页台账不一致')
    counts['asOf'] = summary['observedAt'][:10]
    counts['reviewedDrafts'] = summary['draftsAtRun']
    counts['processing'].update(preparedPages=pages, ocrPages=args.ocr_pages, pageLedger={
        'observedAt': summary['observedAt'], **totals,
    })
    index = {'schema': 1, 'asOf': summary['observedAt'], 'manuals': manuals}
    output = args.output_directory or COLLECTION_DIR
    output.mkdir(parents=True, exist_ok=True)
    if args.live_progress:
        progress = json.loads(args.live_progress.read_text(encoding='utf-8'))
        specifications = read_specification_progress(args.specification_report, pages)
        write_live_feed(output, counts, index, progress, exported_blank, exported_splits, pages, specifications)
    else:
        write_json(output / '拖拉机手册逐页进度.json', index)
        write_json(output / '拖拉机手册清点.json', counts, indented=True)
    print(json.dumps({'pdfFiles': len(manuals), 'physicalPages': pages, **totals,
                      'directPdfPagesAdded': cited_pages, 'directPdfLinksAdded': links}, ensure_ascii=False))


if __name__ == '__main__':
    main()
