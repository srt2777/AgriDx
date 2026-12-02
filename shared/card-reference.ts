import archiveScopeTokens from './tractor-card-scope-tokens.json';
import type { ChatKnowledgeSource, ChatResponse } from './chat';

type CardRow = [id: string, title: string, line: number];
export interface CardDocument { filename: string; title: string; source?: string; cards: CardRow[] }
export interface CardMatch { entryId: string; title: string; body: string; citation: ChatKnowledgeSource }
export interface CardArchive {
  search(query: string, signal?: AbortSignal, scope?: { brand?: string; model?: string }): Promise<CardMatch[]>;
}
const status = '第二批知识卡，来源与适用范围待核验';
const sourceRoot = 'https://github.com/srt2777/AgriDx/blob/f8598d87145063e3feb9aefe5703fe7b036cd191/知识库/改动记录/2026-12-02-拖拉机知识卡第二批/待审知识卡/';
const norm = (value: string) => value.normalize('NFKC').toLowerCase();
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : undefined;
const stopWords = new Set(['查找','查看','请问','一下','如何','这个','什么','怎么','哪些','怎样','拖拉机','知识卡','资料','请','的']);
const coveredScope = new Set(archiveScopeTokens);
const exactId = /^KB-[a-z0-9_.-]+$/i;
const modelWords = (value: string): string[] => norm(value).match(/[a-z0-9]+(?:[.][0-9]+)?/g) ?? [];
const brandTags: Record<string, string> = { '约翰迪尔':'jd', '久保田':'kubota', '纽荷兰':'new-holland', '福特':'ford', '麦赛福格森':'massey', '道依茨法尔':'deutz', '凯斯':'case' };
function words(query: string) {
  const tokens = segmenter
    ? Array.from(segmenter.segment(norm(query)), part => part.isWordLike ? part.segment : '')
    : norm(query).match(/[a-z0-9]+|[\p{Script=Han}]+/gu) ?? [];
  return [...new Set(tokens.filter(word => !stopWords.has(word) && (word.length >= 2 || /\d/.test(word))))];
}

export function createCardArchive(loadCatalog: () => Promise<CardDocument[]>, readMarkdown: (filename: string, signal?: AbortSignal) => Promise<string>): CardArchive {
  let catalog: Promise<CardDocument[]> | undefined;
  return { async search(input, signal, scope) {
    const query = input.trim();
    if (!query || query.length > 200) return [];
    signal?.throwIfAborted();
    // Ordinary device chat stays offline for machines outside this batch. Explicit
    // searches can still find individual variants mentioned only within a heading.
    if (scope) {
      const deviceTokens = modelWords(scope.model ?? '').filter(word => /\d/.test(word));
      if (!deviceTokens.length || deviceTokens.some(word => !coveredScope.has(word))) return [];
    }
    catalog ??= loadCatalog().catch(error => { catalog = undefined; throw error; });
    const docs = await catalog;
    signal?.throwIfAborted();
    const id = exactId.test(query) ? query.toUpperCase() : undefined;
    const terms = id ? [] : words(query);
    const models = new Set([...modelWords(query), ...modelWords(scope?.model ?? '')].filter(word => /\d/.test(word)));
    const brands = Object.entries(brandTags).filter(([name]) => query.includes(name) || scope?.brand === name);
    const hits: { doc: CardDocument; index: number; score: number }[] = [];
    for (const doc of docs) {
      const label = norm(doc.title + ' ' + doc.filename.slice(0, -3));
      const labels = new Set(modelWords(label));
      if (!id && brands.some(([name, tag]) => !label.includes(name) && !label.includes(tag))) continue;
      if (!id && scope?.brand && !brands.length && !label.includes(norm(scope.brand))) continue;
      const part = query.match(/(?:前|后)悬挂/)?.[0];
      const filename = doc.filename.slice(0, -3);
      const nameTokens = new Set(modelWords(filename));
      const topics = terms.filter(term => !models.has(term) && !nameTokens.has(term) &&
        !brands.some(([name]) => name.includes(term)));
      const otherModels = [...models].filter(model => !labels.has(model));
      if (!id && !topics.length && (scope || !terms.some(term => label.includes(term)))) continue;
      for (let i = 0; i < doc.cards.length; i++) {
        const [entryId, title] = doc.cards[i];
        if (id && entryId.toUpperCase() !== id) continue;
        let score = 1;
        if (!id) {
          const heading = norm(title);
          if (otherModels.length && !otherModels.every(model => modelWords(heading).includes(model))) continue;
          if (part && heading.includes(part === '前悬挂' ? '后悬挂' : '前悬挂') && !heading.includes(part)) continue;
          const matched = topics.filter(term => heading.includes(term));
          if (topics.length && (matched.length === 0 || matched.length < topics.length / 2)) continue;
          score += matched.reduce((sum, term) => sum + term.length, 0);
          if (part && heading.includes(part)) score += part.length;
          if (heading.includes(norm(query))) score += 20;
        }
        if (hits.length === 3 && score <= hits[2].score) continue;
        hits.push({ doc, index:i, score });
        hits.sort((a,b) => b.score-a.score);
        if (hits.length > 3) hits.pop();
      }
    }
    const documents = new Map<string, string[]>();
    const matches: CardMatch[] = [];
    for (const { doc, index } of hits) {
      signal?.throwIfAborted();
      let lines = documents.get(doc.filename);
      if (!lines) {
        lines = (await readMarkdown(doc.filename, signal)).split(/\r?\n/);
        documents.set(doc.filename, lines);
      }
      const [entryId, title, line] = doc.cards[index];
      if (lines[line-1] !== '## ' + entryId + '｜' + title && lines[line-1] !== '## ' + entryId + '|' + title) throw new Error('Card index and body disagree');
      const body = lines.slice(line, (doc.cards[index+1]?.[2] ?? lines.length + 1)-1).join('\n').trim();
      const evidence = body.match(/^- (?:来源编号|证据|来源定位)[：:]\s*(.+)$/m)?.[1];
      const condition = body.match(/^- (?:适用条件|适用范围|适用机型)[：:]\s*(.+)$/m)?.[1];
      const sourceId = evidence?.match(/SRC-[A-Z\d_.-]+/i)?.[0] ?? doc.source;
      const inlinePage = body.match(/PDF\s*(?:物理)?第?\s*\d+(?:\s*[–—至~～-]\s*\d+)?\s*页/i)?.[0];
      matches.push({entryId, title, body, citation: {entryId, sourceId, heading:title, sourceTitle:doc.title,
        source:sourceRoot + encodeURIComponent(doc.filename) + '#L' + line, locator:evidence || inlinePage || '知识卡第 ' + line + ' 行',
        scopeBoundary:condition || '按卡片和手册版次核对具体机型与配置。', entryType:'待审知识卡',
        status, evidenceLabel:status, diagnosticEvidence:false, usage:'reference-only', applicability:'pending', referenceVerification:'pending' }});
    }
    return matches;
  }};
}

export function relatedCardLinks(sources: ChatKnowledgeSource[]): string {
  const cards = sources.filter(source => source.entryType === '待审知识卡' && source.source.startsWith(sourceRoot));
  if (!cards.length) return '';
  return '\n\n相关待核验知识卡\n' + cards.map(card => '[' + card.entryId + '](' + card.source + ') ' + card.heading).join('\n');
}

export async function cardLookupReply(question: string, archive: CardArchive, signal?: AbortSignal): Promise<ChatResponse | undefined> {
  const request = /^(?:请)?(?:查找|查看|查阅|检索|搜索|引用|查|读)(?:第二批|待审)?(?:知识卡(?:片)?|知识条目)\s*[:：]?\s*(.*)$/s.exec(question.trim());
  const query = request ? request[1].trim() : question.trim();
  if (!request && !exactId.test(query)) return;
  if (/^RK-/i.test(query) || (question.trim().startsWith('查知识条目') && !exactId.test(query))) return;
  let cards: CardMatch[] = [];
  let failed = false;
  try { cards = await archive.search(query, signal); }
  catch { signal?.throwIfAborted(); failed = true; }
  // Let established canonical KB lookup and research queries run when they own the ID.
  if (!cards.length && (!request || (exactId.test(query) && !/第二批|待审/.test(question)))) return;
  const text = cards.length ? [status, ...cards.map(card =>
    '### ' + card.title + '\n' + (exactId.test(query) ? card.body : card.body.slice(0, 1200)) +
    '\n\n[' + card.entryId + ' · 查看原卡](' + card.citation.source + ')')].join('\n\n') :
    failed ? '暂时无法读取知识卡。' : '未找到匹配知识卡。可输入完整编号，或使用机型和主题关键词。';
  return { choices:[{message:{role:'assistant',content:text}}], provider:'knowledge-base', model:'tractor-card-archive',
    answerMode:'local-evidence', fellBack:false, knowledgeChunks:cards.length, knowledgeSources:cards.map(card=>card.citation) };
}
