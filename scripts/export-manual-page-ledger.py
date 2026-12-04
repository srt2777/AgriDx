"""Publish the aggregate and page-level status of a reviewed manual ledger."""

import argparse
from pathlib import Path
import json
import sqlite3


COLLECTION_DIR = Path(__file__).resolve().parents[1] / (
    '知识库/整理后的知识库/农用拖拉机知识库/采集记录'
)
STATES = ('原文已分段', 'OCR已分段待看图', '待识别图文', '文字层待校正')


def export_pages(db):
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
            status = [state, formal, draft]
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
    return manuals, totals


def write_json(path, value, *, indented=False):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2 if indented else None,
                              separators=None if indented else (',', ':')) + '\n', encoding='utf-8')
    tmp.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ledger', type=Path)
    parser.add_argument('summary', type=Path)
    parser.add_argument('--ocr-pages', type=int, required=True)
    args = parser.parse_args()
    summary = json.loads(args.summary.read_text(encoding='utf-8'))
    with sqlite3.connect(f'{args.ledger.resolve().as_uri()}?mode=ro', uri=True) as db:
        db.execute('BEGIN')
        manuals, totals = export_pages(db)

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
    write_json(COLLECTION_DIR / '拖拉机手册逐页进度.json', {
        'schema': 1, 'asOf': summary['observedAt'], 'manuals': manuals,
    })
    write_json(counts_file, counts, indented=True)
    print(json.dumps({'pdfFiles': len(manuals), 'physicalPages': pages, **totals}, ensure_ascii=False))


if __name__ == '__main__':
    main()
