#!/usr/bin/env python3
"""提取整册或指定物理页的 PDF 文本层，供对照原页复核。"""
import argparse
import json
import re
from pathlib import Path


def page_numbers(spec, total):
    if spec is None:
        return range(1, total + 1)
    selected = set()
    for item in spec.split(','):
        match = re.fullmatch(r'\s*([0-9]+)(?:-([0-9]+))?\s*', item)
        if not match:
            raise ValueError(f'无效的物理页范围 {item!r}')
        first, last = int(match[1]), int(match[2] or match[1])
        if not 1 <= first <= last <= total:
            raise ValueError(f'物理页范围 {item!r} 超出 1–{total} 或顺序颠倒')
        selected.update(range(first, last + 1))
    return sorted(selected)


def review_columns(page, fraction):
    import fitz

    # Text coordinates refer to the unrotated crop, including on rotated pages.
    split = page.cropbox.width * fraction
    groups = {'left': [], 'right': [], 'crossing': []}
    blocks = page.get_text('dict', flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)['blocks']
    for block in blocks:
        for line in block.get('lines', []):
            text = ''.join(span['text'] for span in line['spans'])
            if not text.strip():
                continue
            left, top, right, _ = line['bbox']
            key = 'left' if right <= split else 'right' if left >= split else 'crossing'
            groups[key].append((top, left, text))
    return {key: '\n'.join(text for _, _, text in sorted(lines)) for key, lines in groups.items()}


def extract(path, pages=None, column_split=None):
    import fitz

    if column_split is not None and not 0 < column_split < 1:
        raise ValueError('分栏线须在页面宽度的 0 和 1 之间')
    items = []
    with fitz.open(path) as document:
        total = len(document)
        for number in page_numbers(pages, total):
            page = document[number - 1]
            text = page.get_text('text') or ''
            item = {'page': number, 'chars': len(text.strip()), 'text': text}
            if column_split is not None:
                item['review_columns'] = review_columns(page, column_split)
            items.append(item)
    return {'pages': total, 'text_pages': sum(item['chars'] > 30 for item in items), 'items': items}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf')
    parser.add_argument('--out', required=True)
    parser.add_argument('--pages', help='选择物理页，例如 20,49-51,55')
    parser.add_argument('--column-split', type=float, help='目视核对后的分栏线占未旋转页面宽度的比例，例如 0.5')
    args = parser.parse_args()
    try:
        result = extract(args.pdf, args.pages, args.column_split)
    except ValueError as error:
        parser.error(str(error))
    output = {'pdf': args.pdf, 'pages': result['pages'], 'text_pages': result['text_pages'], 'page_text': result['items']}
    if args.column_split is not None:
        output['column_split'] = args.column_split
    Path(args.out).write_text(json.dumps(output, ensure_ascii=False), encoding='utf-8')
    print(json.dumps({'pages': result['pages'], 'text_pages': result['text_pages']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
