import { publicationReply } from './publication-reply';
import { handoffKind } from '../knowledge/publication-lookup';
import type { ChatKnowledgeSource, ChatResponse } from '../../shared/chat';
import { manualFocusAnswer, manualReferenceType, oilComparison, type parseManualReference } from '../../shared/manual-reference';
import { hasIndexedReference, referenceVerification } from '../knowledge/evidence';
import { archiveModelKey, archiveModelKeys, canonicalBrand } from '../knowledge/scope';
import { isRimTreadEntry, rimTreadLocator, rimTreadReference } from '../knowledge/rim-tread';
import { sriSpeedReference } from '../knowledge/sri-speed';
import { axleReference } from '../knowledge/axle-chart';
import { printedOilTurn } from './printed-oil';
import { editionTurn } from './printed-editions';
import type { RetrievalContext } from '../knowledge/scope';
import { parsePages } from '../knowledge/pages';
import type { KnowledgeChunk } from '../knowledge/types';

type Reference = NonNullable<ReturnType<typeof parseManualReference>>;

function response(content: string, knowledgeSources: ChatKnowledgeSource[] = []): ChatResponse {
  return {
    choices: [{ message: { role: 'assistant', content } }], provider: 'knowledge-base',
    model: 'manual-reference', answerMode: 'local-evidence', fellBack: false,
    knowledgeChunks: knowledgeSources.length, knowledgeSources,
  };
}

// A clarification is still a structured turn for knowledge-only clients.
// No edition has been verified yet, so there must be no citation or cause.
function clarify(content: string): ChatResponse {
  return { ...response(content), diagnosticReply: {
    understanding: content, supportLevel: 'none', causes: [], suggestions: [], questions: [], sourceNote: '',
  } };
}

export function printedManualRequest(history: { role: string; content: string }[], selected: RetrievalContext) {
  const edition = editionTurn(history, selected);
  if (edition?.clarification) return clarify(edition.clarification);
  if (edition?.entryId) return { ...edition, filters: [], english: false };
  const turn = printedOilTurn(history, selected);
  if (turn?.clarification) return clarify(turn.clarification);
  if (turn?.entryId) return { entryId: turn.entryId, sourceId: oilComparison.source, model: '1054', filters: [], english: false };
}

/** Explain the record the reader opened, without treating a handbook edition,
 * a search filter or an alternative model on the page as a confirmed machine. */
export function manualReferenceReply(ref: Reference, candidates: KnowledgeChunk[],
  selected: { brand?: string; model?: string }): ChatResponse {
  const t = (zh: string, en: string) => ref.english ? en : zh;
  const rows = candidates.filter(row => row.entryId === ref.entryId && row.sourceId === ref.sourceId);
  const row = rows.length === 1 ? rows[0] : undefined;
  if (!row || !hasIndexedReference(row) || referenceVerification(row.status) !== 'verified' ||
      row.riskLevel === 'high' || !manualReferenceType(row.entryType, row.entryId, row.status, row.text) ||
      !row.pages?.pdf ||
      !row.locator || !row.version || !row.scopeBoundary?.trim()) {
    return response(t('这条手册资料当前没有可引用的已核验原页。请回到机型目录核对编号、来源和复核状态。',
      'No verified manual page is available for this selection. Check the entry, source and review status in the model directory.'));
  }

  const comparison = row.entryId === oilComparison.housing || row.entryId === oilComparison.hub;
  if (comparison && (row.entryType !== '资料核验' || row.sourceId !== oilComparison.source || rows.length !== candidates.length ||
      row.requiredManualNumber !== 'OMSJ16422' || row.requiredManualIssue !== 'L4' || !/^OMSJ16422 L4(?:，|$)/.test(row.version) ||
      row.models?.length !== 1 || row.models[0] !== '1054' || row.model !== '1054' || row.brand !== '约翰迪尔' ||
      row.pages.pdf !== '159' || row.pages.printed !== '125-3' || ref.filters.length ||
      row.locator !== 'PDF物理第159页，印刷第125-3页；PDF物理第129页，印刷第95-8页' ||
      !row.scopeBoundary.includes('请核准实际前桥型号及对应的厂家技术资料。'))) {
    return response(t('两处原印的资料不完整，请先核对前桥铭牌和厂家对应技术资料。',
      'The comparison is incomplete. Check the axle plate and the applicable manufacturer documentation.'));
  }

  const filters = ref.filters;
  const mismatch = (values: string[], expected?: string) => {
    const chosen = filters.filter(value => values.includes(value));
    return chosen.length > 1 || (chosen.length === 1 && !!expected && chosen[0] !== expected);
  };
  if (!selected.brand || !selected.model || !row.brand || canonicalBrand(row.brand) !== canonicalBrand(selected.brand) ||
      (handoffKind(row.entryId) && !row.models?.length) || !archiveModelKeys(row).includes(archiveModelKey(selected.model)) ||
      mismatch(['CAB', 'ROPS'], row.configuration) || mismatch(['2WD', '4WD'], row.driveConfiguration) ||
      mismatch(['国三', '国四'], row.emissionStage)) {
    return response(t('请先核对铭牌和当前选择的品牌、完整型号及配置。所选资料与当前车辆还不能对应。',
      'Check the make, full model and configuration against the nameplate. The selected entry could not be matched.'));
  }

  if (handoffKind(row.entryId)) {
    return publicationReply({ kind: 'id', id: ref.entryId, keys: [], question: '', identity: '' }, [row], ref.english);
  }

  // Different models in the same entry can point to different printed
  // pages. Narrow the citation without writing to a shared index object.
  const model = selected.model.toUpperCase();
  const locator = isRimTreadEntry(row.entryId) ? rimTreadLocator(row.locator, model) : row.locator;
  const lines = row.text.split(/\r?\n/);
  const facts = lines.filter(line => line.startsWith('- 手册要点：'));
  const point = /^KB-JD-[A-Z0-9-]+-FOCUS-\d{3}$/.test(row.entryId ?? '') ? manualFocusAnswer(row.text)
    : facts.length === 1 ? facts[0].replace(/^- 手册要点：/, '').trim() : '';
  if (!point || !locator) {
    return response(t('该页需结合原表阅读，请在机型目录展开原条目。', 'Open the entry in the model directory to consult the original table.'));
  }
  const reference = rimTreadReference({ ...row, locator }, model) ?? sriSpeedReference(row, model) ?? axleReference(row, model);
  const limits = lines.flatMap(line => {
    const match = /^- (适用范围|限制|安全[^：]*|警告|禁止|注意事项|适用条件|脚注|表头条件|原印核对|使用限制|补证范围|图表边界|同册配置依据|同页条件与提示|同段提示|工序条件|整理边界)：(.+)$/.exec(line);
    if (!match) return [];
    const value = (match[1] === '图表边界' ? match[2].split('｜').at(-1)! : match[2]).trim();
    if (!value || point.includes(value) || reference?.conditions.includes(value)) return [];
    if (/^适用(范围|条件)$/.test(match[1]) && row.scopeBoundary!.includes(value)) return [];
    return [value];
  });
  const scope = [...new Set([reference?.conditions ?? row.scopeBoundary, ...limits])].join('\n\n');
  const edition = row.requiredManualNumber ? [row.requiredManualNumber, row.requiredManualIssue].filter(Boolean).join(' ') : row.version;
  const citation: ChatKnowledgeSource = {
    entryId: row.entryId, sourceId: row.sourceId, heading: row.heading, source: row.source,
    entryType: row.entryType, evidenceKind: 'archive', evidenceLabel: t('已核验手册 · 查阅', 'Verified manual · Reference'),
    sourceIndexed: true, referenceVerification: 'verified', applicability: 'pending',
    usage: 'reference-only', diagnosticEvidence: false, locator, version: row.version,
    scopeBoundary: row.scopeBoundary, answerScope: scope, sourceTitle: row.sourceTitle,
    pages: locator === row.locator ? row.pages : parsePages(locator), models: row.models, status: row.status,
  };
  if (comparison) {
    // The original point already carries this exact warning. Preserve all
    // other limits and keep the unabridged scope in the evidence panel.
    const limits = scope.split(/\n+/).filter(line =>
      line !== '针对1054型核对 OMSJ16422 L4 中两处原印。请核准实际前桥型号及对应的厂家技术资料。');
    return response([t('**两处原印不一致，先别按其中一个数加油。**',
      '**The two pages disagree. Do not choose either amount for filling.**'), point,
      ...limits, edition + ' · ' + locator].join('\n\n'), [citation]);
  }
  return response([point, t('**适用条件**　', '**Scope**  ') + scope,
    edition + ' · ' + locator,
    t('仅供查阅。作业前请核对本机配置、序列号和随车手册印次。', 'Reference only. Check the configuration, serial number and edition supplied with your machine before use.'),
  ].join('\n\n'), [citation]);
}
