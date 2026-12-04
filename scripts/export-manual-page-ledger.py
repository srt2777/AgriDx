"""Publish the aggregate and page-level status of a reviewed manual ledger."""

import argparse
from datetime import datetime
from hashlib import sha256
from pathlib import Path
import json
import sqlite3
from zoneinfo import ZoneInfo


COLLECTION_DIR = Path(__file__).resolve().parents[1] / (
    '知识库/整理后的知识库/农用拖拉机知识库/采集记录'
)
STATES = ('原文已分段', 'OCR已分段待看图', '待识别图文', '文字层待校正')


def export_pages(db, verified_blank):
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
    return manuals, totals, exported_blank


def write_json(path, value, *, indented=False):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2 if indented else None,
                              separators=None if indented else (',', ':')) + '\n', encoding='utf-8')
    tmp.replace(path)


def write_live_feed(directory, counts, index, progress, blank_count, pages):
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
        'confirmedBlankPages': blank_count,
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ledger', type=Path)
    parser.add_argument('summary', type=Path)
    parser.add_argument('--ocr-pages', type=int, required=True)
    parser.add_argument('--output-directory', type=Path)
    parser.add_argument('--live-progress', type=Path, help='本地台账进度 API 的 JSON 快照')
    parser.add_argument('--blank-report', type=Path, help='原件空白页核对记录')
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
        manuals, totals, exported_blank = export_pages(db, verified_blank)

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
        write_live_feed(output, counts, index, progress, exported_blank, pages)
    else:
        write_json(output / '拖拉机手册逐页进度.json', index)
        write_json(output / '拖拉机手册清点.json', counts, indented=True)
    print(json.dumps({'pdfFiles': len(manuals), 'physicalPages': pages, **totals}, ensure_ascii=False))


if __name__ == '__main__':
    main()
