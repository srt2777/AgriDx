import { useState, type FormEvent } from 'react';
import ledgerUrl from '../../../知识库/整理后的知识库/农用拖拉机知识库/采集记录/拖拉机手册逐页进度.json?url';

type PageRun = [lastPage: number, state: 0 | 1 | 2 | 3 | 4, formal: number, draft: number, fullySplit?: true];
type Manual = [sha: string, brand: string, models: string, manual: string, edition: string, runs: PageRun[]];
type Ledger = {
  schema: 1;
  asOf: string;
  manuals: Manual[];
  duplicatePages?: Record<string, [page: number, original: number][]>;
  footerOnlyPages?: Record<string, number[]>;
  sharedContentPages?: Record<string, [pdfPage: number, printedPage: string][]>;
};

interface Props {
  translate: (zh: string, en: string) => string;
  formatCount: (count: number) => string;
  liveIndex?: string;
}

async function readLedger(url: string): Promise<Ledger> {
  const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error('Ledger asset unavailable');
  const expected = /\/manual-page-ledger-([a-f0-9]{64})\.json$/.exec(url)?.[1];
  let data: Ledger;
  if (expected) {
    const bytes = await response.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const actual = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    if (actual !== expected) throw new Error('Ledger snapshot mismatch');
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as Ledger;
  } else data = await response.json() as Ledger;
  if (data.schema !== 1 || !Array.isArray(data.manuals) || !Number.isFinite(Date.parse(data.asOf))) {
    throw new Error('Unknown ledger format');
  }
  return data;
}

export default function ManualPageLookup({ translate: t, formatCount, liveIndex }: Props) {
  const [identifier, setIdentifier] = useState('');
  const [physicalPage, setPhysicalPage] = useState('1');
  const [cached, setCached] = useState<{ url: string; ledger: Ledger }>();
  const [result, setResult] = useState('');
  const [choices, setChoices] = useState<Manual[]>([]);
  const [busy, setBusy] = useState(false);

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = identifier.trim().toLowerCase();
    if (!query || busy) return;
    setChoices([]);
    setBusy(true);
    setResult(t('正在查询物理页。', 'Looking up the page.'));
    try {
      const url = liveIndex ?? ledgerUrl;
      let data = cached?.url === url ? cached.ledger : undefined;
      if (!data) {
        try {
          data = await readLedger(url);
          setCached({ url, ledger: data });
        } catch (error) {
          if (!liveIndex) throw error;
          data = cached?.url === ledgerUrl ? cached.ledger : await readLedger(ledgerUrl);
          setCached({ url: ledgerUrl, ledger: data });
        }
      }
      const isHash = /^[a-f0-9]{8,64}$/.test(query);
      const matches = data.manuals.filter(([sha, , , manual]) =>
        manual.trim().toLowerCase() === query || (isHash && sha.startsWith(query)));
      if (matches.length === 0) {
        setResult(t('这个手册编号或 SHA-256 前缀未在当前台账找到。', 'No manual matches this number or SHA-256 prefix.'));
        return;
      }
      if (matches.length > 1) {
        setChoices(matches);
        setResult(t('编号对应多份原件。选择一个原件前缀后再查询。', 'Multiple PDFs match. Choose a source prefix and search again.'));
        return;
      }
      const [sha, brand, models, manual, edition, runs] = matches[0];
      const total = runs.at(-1)?.[0] ?? 0;
      const page = Number(physicalPage);
      const run = Number.isSafeInteger(page) && page >= 1 ? runs.find(([last]) => last >= page) : undefined;
      if (!run) {
        setResult(t(`这份原件共 ${formatCount(total)} 页，请输入有效页码。`, `This PDF has ${formatCount(total)} pages. Enter a valid page number.`));
        return;
      }
      const [, state, formal, draft, fullySplit] = run;
      const duplicates = data.duplicatePages?.[sha];
      const original = Array.isArray(duplicates) ? duplicates.find(pair =>
        Array.isArray(pair) && pair[0] === page && Number.isSafeInteger(pair[1]) && pair[1] > 0 && pair[1] < page
      )?.[1] : undefined;
      const footerOnlyPages = data.footerOnlyPages?.[sha];
      const footerOnly = state === 2 && formal === 0 && draft === 0 && Array.isArray(footerOnlyPages) && footerOnlyPages.includes(page);
      const sharedPages = data.sharedContentPages?.[sha];
      const sharedPrintedPage = Array.isArray(sharedPages) ? sharedPages.find(pair =>
        Array.isArray(pair) && pair[0] === page && typeof pair[1] === 'string' &&
        /^[a-z0-9]{1,12}(?:-[a-z0-9]{1,12})?$/i.test(pair[1])
      )?.[1] : undefined;
      const states = [
        t('原文已分段', 'Text segmented'),
        t('OCR 已分段，待看原图', 'OCR segmented, image review pending'),
        t('待识别图文', 'Image and text recognition pending'),
        t('文字层待校正', 'Text layer needs correction'),
        t('原件已确认空白', 'Source page confirmed blank'),
      ];
      setResult([
        ...[brand, models, manual, edition].filter(Boolean),
        t(`物理第 ${formatCount(page)} / ${formatCount(total)} 页`, `PDF page ${formatCount(page)} / ${formatCount(total)}`),
        original !== undefined ? t(
          `已确认与物理第 ${formatCount(original)} 页重复，引用首现页。`,
          `Confirmed duplicate of PDF page ${formatCount(original)}. Cite the first occurrence.`,
        ) : footerOnly ? t('已核对，仅有页边标记，无正文或图表。', 'Reviewed. Only running marks, with no text or figures.') : fullySplit ? (draft
          ? t('整页拆分已验收，含待审核条目', 'Full page verified, includes entries awaiting review')
          : t('整页拆分已验收，条目已归档', 'Full page verified, entries archived'))
          : sharedPrintedPage ? t(
            `已核对共用内容，引用本册印刷页 ${sharedPrintedPage}。`,
            `Shared content verified. Cite printed page ${sharedPrintedPage} of this manual.`,
          ) : states[state],
        t(`正式引用 ${formatCount(formal)} 条，待审引用 ${formatCount(draft)} 条`,
          `${formatCount(formal)} published citations, ${formatCount(draft)} draft citations`),
      ].join(' · '));
    } catch {
      setResult(t('逐页台账暂时无法读取，请重试。', 'The page ledger is temporarily unavailable. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return <section className="manual-page-lookup" aria-labelledby="manual-page-lookup-heading">
    <h3 id="manual-page-lookup-heading">{t('按手册查物理页', 'Look up a PDF page')}</h3>
    <form onSubmit={lookup}>
      <label>{t('手册编号或 SHA-256 前缀', 'Manual number or SHA-256 prefix')}
        <input required maxLength={96} placeholder="9Y011-12632" value={identifier} onChange={event => setIdentifier(event.target.value)} autoComplete="off" />
      </label>
      <label>{t('物理页码', 'PDF page')}
        <input required type="number" min={1} value={physicalPage} onChange={event => setPhysicalPage(event.target.value)} />
      </label>
      <button type="submit" disabled={busy}>{t('查询', 'Look up')}</button>
    </form>
    {result && <p role="status">{result}</p>}
    {choices.length > 0 && <ul>
      {choices.map(([sha, brand, models, , edition]) => <li key={sha}>
        <button type="button" onClick={() => { setIdentifier(sha); setChoices([]); setResult(''); }}>
          {[sha.slice(0, 12), brand, models, edition].filter(Boolean).join(' · ')}
        </button>
      </li>)}
    </ul>}
  </section>;
}
