import archiveScopeTokens from './tractor-card-scope-tokens.json';
import release from './card-archive-release.json';
import type { ChatKnowledgeSource, ChatResponse } from './chat';

interface CardAttributes { hold?: string; group?: string; scope?: number }
export type CardRow = [id: string, title: string, line: number, attributes?: CardAttributes];
export interface CardDocument {
  filename: string; title: string; source?: string; cards: CardRow[];
  batch?: string; headingTokens?: string[]; part?: number; count?: number; first?: string; last?: string;
  supplement?: boolean; models?: string[]; brand?: string; modelSets?: string[]; specialty?: string; scopeNote?: string;
}
export interface CardMatch { entryId: string; title: string; body: string; citation: ChatKnowledgeSource }
export interface CardArchive {
  search(query: string, signal?: AbortSignal, scope?: { brand?: string; model?: string }): Promise<CardMatch[]>;
}
const status = '资料知识卡，来源与适用范围待核验，仅供查阅';
const sourceRoot = 'https://github.com/srt2777/AgriDx/blob/';
const updates = new Map(release.updates.map(item => [item.batch, item]));
const allowedRoots = [release.commit, ...release.updates.map(item => item.commit)].map(commit => sourceRoot + commit + '/');
function batchFor(doc: CardDocument) {
  if (!doc.batch) return;
  const item = updates.get(doc.batch);
  if (!item || !doc.supplement) throw Error('Unknown reference card batch');
  return item;
}
export function cardDirectoryFor(doc: CardDocument) {
  return batchFor(doc)?.directory ?? (doc.supplement ? release.addition : release.legacy);
}
function cardUrl(doc: CardDocument, line: number) {
  const commit = batchFor(doc)?.commit ?? release.commit;
  return sourceRoot + commit + '/' + cardDirectoryFor(doc) + '/' + encodeURIComponent(doc.filename) + '#L' + line;
}
const norm = (value: string) => value.normalize('NFKC').toLowerCase();
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : undefined;
const stopWords = new Set(['查找','查看','请问','一下','如何','这个','什么','怎么','哪些','怎样','拖拉机','知识卡','资料','请','的']);
const coveredScope = new Set(archiveScopeTokens);
const exactId = /^KB-[a-z0-9_.-]+$/i;
const modelWords = (value: string): string[] => norm(value).match(/[a-z0-9]+(?:[.][0-9]+)?/g) ?? [];
const brandTags: Record<string, string> = { '约翰迪尔':'jd', '久保田':'kubota', '纽荷兰':'new-holland', '福特':'ford', '麦赛福格森':'massey', '道依茨法尔':'deutz', '凯斯':'case', '东风':'dongfeng', '沃得':'wode', '雷沃':'lovol', '东方红':'yto', '芬特':'fendt', '洋马':'yanmar', '白俄罗斯':'belarus' };
function words(query: string) {
  const tokens = segmenter
    ? Array.from(segmenter.segment(norm(query)), part => part.isWordLike ? part.segment : '')
    : norm(query).match(/[a-z0-9]+|[\p{Script=Han}]+/gu) ?? [];
  return [...new Set(tokens.filter(word => !stopWords.has(word) && (word.length >= 2 || /\d/.test(word))))];
}

// A filename can contain a reseller's guessed model (for example 936). Only index documented models.
export const cardLabel = (doc: CardDocument) => norm(doc.supplement ? doc.title : doc.title + ' ' + doc.filename.slice(0, -3));
export function cardModelTokens(doc: CardDocument) {
  return modelWords(cardLabel(doc)).filter(word => /\d/.test(word));
}
// Evidence is never translated. These aliases only locate candidate headings.
const vocabulary = [
  ['空气滤清器','空气过滤器','空滤','空气滤芯','air cleaner','air filter'],
  ['机油压力','油压','oil pressure'], ['机油滤清器','机滤','engine oil filter','oil filter'],
  ['动力输出轴','动力输出','pto','power take-off'], ['蓄电池','电瓶','battery'],
  ['水温','冷却液温度','coolant temperature'],
  ['冷却液','防冻液','coolant'], ['燃油滤清器','柴油滤清器','柴滤','fuel filter'],
  ['更换发动机机油','更换机油','换机油','换发动机油','changing engine oil','change engine oil','engine oil change'],
  ['机油','发动机油','engine oil'], ['发动机故障','发动机问题','发动机故障表','engine troubleshooting','engine problems'],
  ['液压','hydraulic'], ['变速箱','变速器','transmission'], ['离合器','clutch'],
  ['制动','刹车','brake'], ['三点悬挂','三点悬挂装置','3-point hitch','three-point hitch'],
  ['转向','steering'], ['锁紧垫圈','lock washer'],
];
// Two 2025R export books are labelled for different serial prefixes. The
// attachment filename is never a model alias. Conflicting qualifiers must
// not fall back to a less-specific hit in the other book.
function bookQuery(query: string, scopeModel?: string) {
  const text = norm(query);
  if (!variant(text + ' ' + (scopeModel ?? '')).includes('2025r')) return { text, keys: [] };
  const keys: string[] = [];
  const remaining = text.replace(/(?:omtr\d{6}|[a-z]\d|(?:np|rs)\d{6})(?![a-z0-9])/g,
    (word, i: number) => {
      if (i && /[a-z0-9]/.test(text[i-1])) return word;
      const serial = /^(np|rs)(\d{6})$/.exec(word);
      keys.push(serial && Number(serial[2]) > 0 ? serial[1] + '000001' : word);
      return ' ';
    });
  return { text: remaining, keys };
}
function topicsFor(input: string) {
  const aliases: string[][] = [];
  let rest = norm(input);
  for (const alternatives of vocabulary) {
    const term = alternatives.find(word => rest.includes(word));
    if (!term) continue;
    aliases.push(alternatives);
    rest = rest.replaceAll(term, ' ');
  }
  return { terms:words(rest), aliases };
}
const variant = (s: string) => norm(s).match(/[a-z0-9]+(?:[.-][a-z0-9]+)*/g)?.filter(v=>/\d/.test(v)) ?? [];
function matchesModel(model: string, names: string[]) {
  // Keep the suffix as one token: WF1404-2 and WF1404-3 can require different manuals.
  return names.some(name => variant(name).includes(model));
}

export function createCardArchive(loadCatalog: () => Promise<CardDocument[]>, readMarkdown: (filename: string, signal: AbortSignal | undefined, doc: CardDocument) => Promise<string>,
  readTitles?: (doc: CardDocument, signal?: AbortSignal) => Promise<CardRow[]>,
): CardArchive {
  async function loaded(doc: CardDocument, signal?: AbortSignal) {
    if (doc.part === undefined) return doc;
    if (!readTitles) throw Error('Missing card titles');
    const cards = await readTitles(doc, signal);
    signal?.throwIfAborted();
    return {...doc, cards};
  }
  let catalog: Promise<CardDocument[]> | undefined;
  let direct: Map<string, {doc:CardDocument; index:number; score:number}> | undefined;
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
    if (id && scope) return [];
    // Distinguish Deere part numbers such as 12H 293 from two separate model filters.
    const partId = id ? undefined : norm(query).match(/^(?:件号|零件号)?\s*(\d{1,3}[a-z])[\s-]*(\d{2,6})$/);
    const book = bookQuery(id || partId ? '' : query, scope?.model);
    const { terms, aliases } = topicsFor(book.text);
    const models = new Set([...modelWords(book.text), ...modelWords(scope?.model ?? '')].filter(word => /\d/.test(word)));
    const brands = Object.entries(brandTags).filter(([name]) => query.includes(name) || scope?.brand === name);
    const requested = new Set([...variant(book.text), ...variant(scope?.model ?? '')]);
    const normalized = norm(query);
    const groups = new Set<string>();
    const hits: { doc: CardDocument; index: number; score: number }[] = [];
    if (id && readTitles) {
      for (const item of docs) {
        if ((item.first && id < item.first) || (item.last && id > item.last)) continue;
        const doc = await loaded(item, signal);
        const index = doc.cards.findIndex(([key]) => key.toUpperCase() === id);
        if (index !== -1) { hits.push({doc, index, score:1}); break; }
      }
    } else if (id) {
      if (!direct) {
        direct = new Map();
        for (const doc of docs) doc.cards.forEach(([key], index) => direct!.set(key.toUpperCase(), {doc, index, score:1}));
      }
      const found = direct.get(id);
      if (found) hits.push(found);
    }
    for (let doc of id ? [] : docs) {
      if (partId && !doc.filename.startsWith('jd-720-730-pc532-')) continue;
      if (doc.specialty && (scope || (!query.includes(doc.specialty) && !models.size))) continue;
      if (doc.models && [...requested].some(word => !matchesModel(word, doc.models!))) continue;
      if (book.keys.length) {
        const qualifiers = modelWords([doc.scopeNote, doc.source].join(' '));
        if (book.keys.some(key => !qualifiers.includes(key))) continue;
      }
      const label = cardLabel(doc);
      const labels = new Set(modelWords(label));
      if (brands.some(([name, tag]) => !label.includes(name) && !label.includes(tag))) continue;
      if (scope?.brand && !brands.length && !label.includes(norm(scope.brand))) continue;
      const part = query.match(/(?:前|后)悬挂/)?.[0];
      const filename = doc.filename.slice(0, -3);
      const nameTokens = new Set(modelWords(doc.supplement ? label : filename));
      const topics = terms.filter(term => !models.has(term) && !nameTokens.has(term) &&
        !brands.some(([name]) => name.includes(term)));
      const otherModels = [...models].filter(model => !labels.has(model));
      if (!partId && !topics.length && !aliases.length && (scope || !terms.some(term => label.includes(term)))) continue;
      if (doc.headingTokens && otherModels.some(model => !doc.headingTokens?.includes(model))) continue;
      doc = await loaded(doc, signal);
      for (let i = 0; i < doc.cards.length; i++) {
        const [, title, , attributes] = doc.cards[i];
        let score = 1;
        {
          if (attributes?.hold || (attributes?.group && groups.has(attributes.group))) continue;
          if (attributes?.scope !== undefined && requested.size) {
            const names = doc.modelSets?.[attributes.scope]?.split(' / ') ?? [];
            if ([...requested].some(word => !matchesModel(word, names))) continue;
          }
          const heading = norm(title);
          if (doc.batch && /^(?:索引|资料索引)|(?:\bcontents\b|目录续|字母索引)/i.test(heading)) score -= 2;
          if (doc.batch && /^故障/.test(title) && /故障|排查|问题|不工作|没劲|无力/.test(query)) score += 2;
          if (partId) {
            const code = heading.match(/^件号\s*(\d{1,3}[a-z])[\s-]*(\d{2,6})(?![a-z0-9])/);
            if (!code || code[1] !== partId[1] || code[2] !== partId[2]) continue;
          }
          if (aliases.some(alternatives => !alternatives.some(term => heading.includes(term)))) continue;
          if (otherModels.length && !otherModels.every(model => modelWords(heading).includes(model))) continue;
          if (part && heading.includes(part === '前悬挂' ? '后悬挂' : '前悬挂') && !heading.includes(part)) continue;
          const matched = topics.filter(term => heading.includes(term));
          if (matched.length + aliases.length < (topics.length + aliases.length) / 2) continue;
          score += matched.reduce((sum, term) => sum + term.length, 0);
          if (part && heading.includes(part)) score += part.length;
          if (heading.includes(normalized)) score += 20;
        }
        if (hits.length === 3 && score <= hits[2].score) continue;
        if (attributes?.group) groups.add(attributes.group);
        hits.push({ doc, index:i, score });
        hits.sort((a,b) => b.score-a.score);
        if (hits.length > 3) hits.pop();
      }
    }
    const documents = new Map<string, string[]>();
    const matches: CardMatch[] = [];
    for (const { doc, index } of hits) {
      signal?.throwIfAborted();
      const [entryId, title, line, attributes] = doc.cards[index];
      const source = cardUrl(doc, line);
      if (attributes?.hold) {
        const heading = '原卡待核对（' + attributes.hold + '）';
        const body = '先核实原件、机型、版次和对应页。当前不引用原卡的参数、判断或操作步骤。';
        matches.push({ entryId, title:heading, body, citation: {entryId, sourceId:doc.source, heading, source,
          sourceTitle:doc.title, locator:'知识卡第 ' + line + ' 行', scopeBoundary:doc.scopeNote || body,
          entryType:'待审知识卡', status, evidenceLabel:heading, diagnosticEvidence:false, usage:'reference-only',
          applicability:'pending', referenceVerification:'pending'} });
        continue;
      }
      let lines = documents.get(doc.filename);
      if (!lines) {
        lines = (await readMarkdown(doc.filename, signal, doc)).split(/\r?\n/);
        documents.set(doc.filename, lines);
      }
      if (lines[line-1] !== '## ' + entryId + '｜' + title && lines[line-1] !== '## ' + entryId + '|' + title) throw new Error('Card index and body disagree');
      // Never extend a card through a formal or superseded heading omitted from the active catalog.
      let end = line;
      while (end < lines.length && !/^#{2,3} KB-/i.test(lines[end])) end++;
      const text = lines.slice(line, end).join('\n').trim();
      const common = doc.batch ? lines.slice(0, 12).find(row => row.startsWith('全册共同条件：'))?.slice(7) : undefined;
      const body = common ? text.replace(/^- 适用条件：(.+)$/m, (_, condition) =>
        '- 适用条件：' + common + (condition === '本段沿用全册共同条件。' ? '' : condition)) : text;
      if (!body) throw Error('Empty card body');
      const evidence = body.match(/^- (?:来源编号|证据|来源定位)[：:]\s*(.+)$/m)?.[1];
      const condition = body.match(/^- (?:适用条件|适用范围|适用机型)[：:]\s*(.+)$/m)?.[1];
      const sourceId = evidence?.match(/SRC-[A-Z\d_.-]+/i)?.[0] ?? doc.source;
      if (doc.batch && (!evidence || !condition || sourceId !== doc.source)) throw Error('Card scope or source mismatch');
      const inlinePage = body.match(/PDF\s*(?:物理)?第?\s*\d+(?:\s*[–—至~～-]\s*\d+)?\s*页/i)?.[0];
      matches.push({entryId, title, body, citation: {entryId, sourceId, heading:title, sourceTitle:doc.title,
        source, locator:evidence || inlinePage || '知识卡第 ' + line + ' 行',
        scopeBoundary:[doc.specialty, doc.scopeNote, condition].filter(Boolean).join(' · ') || '按卡片和手册版次核对具体机型与配置。', entryType:'待审知识卡',
        status, evidenceLabel:status, diagnosticEvidence:false, usage:'reference-only', applicability:'pending', referenceVerification:'pending' }});
    }
    return matches;
  }};
}

export function relatedCardLinks(sources: ChatKnowledgeSource[]): string {
  const cards = sources.filter(source => source.entryType === '待审知识卡' && allowedRoots.some(prefix => source.source.startsWith(prefix)));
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
    '### ' + card.title + '\n' + (card.citation.scopeBoundary && !card.body.includes(card.citation.scopeBoundary)
      ? card.citation.scopeBoundary + '\n' : '') + (exactId.test(query) || card.body.length <= 1200
        ? card.body : '本卡内容较长，请按编号查看完整条件和步骤。') +
    '\n\n[' + card.entryId + ' · 查看原卡](' + card.citation.source + ')')].join('\n\n') :
    failed ? '暂时无法读取知识卡。' : '未找到匹配知识卡。可输入完整编号，或使用机型和主题关键词。';
  return { choices:[{message:{role:'assistant',content:text}}], provider:'knowledge-base', model:'tractor-card-archive',
    answerMode:'local-evidence', fellBack:false, knowledgeChunks:cards.length, knowledgeSources:cards.map(card=>card.citation) };
}
