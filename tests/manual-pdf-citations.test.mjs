import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

test('旧版 PDF 的正式页码按原件、物理页和条目去重，重导保留已有复核状态', () => {
  const program = String.raw`
from pathlib import Path
import json
import runpy

m = runpy.run_path('scripts/export-manual-page-ledger.py')
read = m['physical_references']
assert read('PDF物理第108—109、109页，印刷106—107页。另见PDF 第 31 页，PDF第29页', 120) == {29, 31, 108, 109}
assert read('PDF 第 101、104、112 页；印刷第 99、102、110 页。', 112) == {101, 104, 112}
assert read('PDF 第 20～21 页；印刷第 2-2～2-3 页。', 21) == {20, 21}
assert not read('印刷第4页，文件共12页，参照PDF目录', 40)
for bad in ('PDF第4至9页', 'PDF物理第20—19页', 'PDF第0页', 'PDF第21页'):
    try:
        pages = read(bad, 20)
    except ValueError:
        continue
    assert not pages, bad

apply = m['reconcile_direct_pdfs']
ledger = [['X', 'A', 'B', '', '', [[4, 0, 0, 0], [5, 1, 4, 1, True], [6, 2, 0, 0]]]]
refs = {'X': {2: {'x', 'y'}, 3: {'s', 't'}, 5: {'existing'}, 6: {'z'}}}
assert apply(ledger, refs) == (3, 5)
assert ledger[0][-1] == [[1, 0, 0, 0], [3, 0, 2, 0], [4, 0, 0, 0], [5, 1, 4, 1, True], [6, 2, 1, 0]]
assert apply(ledger, refs) == (0, 0)
try:
    apply([['X', 'A', 'B', '', '', [[6, 4, 0, 0]]]], refs)
    raise AssertionError('blank')
except ValueError:
    pass

directory = m['COLLECTION_DIR']
doc = json.loads((directory / '拖拉机手册逐页进度.json').read_text(encoding='utf-8'))
stats = json.loads((directory / '拖拉机手册清点.json').read_text(encoding='utf-8'))
books = doc['manuals']
by_pdf = m['direct_pdf_citations'](books)
assert by_pdf and by_pdf.keys() <= {book[0] for book in books}
assert apply(books, by_pdf) == (0, 0), 'unpublished direct PDF citations'
cited = 0
for book in books:
    last = 0
    for end, state, formal, draft, *extra in book[5]:
        if formal:
            cited += end - last
        last = end
assert cited == stats['processing']['pageLedger']['pagesWithFormalCitations']
print(len(by_pdf), cited)
`;
  const run = spawnSync(python, ['-B', '-X', 'utf8', '-c', program], { encoding: 'utf8' });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout.trim(), /^\d+ \d+$/);
});
