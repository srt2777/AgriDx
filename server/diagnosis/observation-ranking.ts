import { hasObservation, observationKeys, prioritizeObservations } from '../../agent/learning/observation-windows';
import { decideCoordination, type CoordinationDecision } from '../knowledge/coordination';
import type { KnowledgeChunk } from '../knowledge/types';
import { fieldDanger, type FieldReport } from './field-observations';
import type { DiagnosisRouterInput } from './router';

/** Hints for a single unqualified observation, not a multi-fault
 * report. The original query still drives model, configuration and risk.
 * A printed row describing the opposite movement cannot explain this
 * observation just because both titles include the same component. */
export function observationField(report: FieldReport, question: string) {
  if (fieldDanger(report) || question.length > 88) return;
  const raw = question.normalize('NFKC').replace(/[\s,。?!、]/g, '')
    .replace(/^(?:我家|我的|我这台|这台|这个|我|这车|拖拉机|车子){0,3}/, '')
    .replace(/(?:什么原因|啥原因|咋回事|怎么回事|怎么了|什么毛病|啥毛病)[呢吗啊]?$/, '');
  const cues = observationKeys(report);
  if (cues.length !== 2) return;
  if (report.family === 'start') {
    const subject = raw.replace(/^(?:一|刚)?(?:打火|起动|启动|拧钥匙)(?:的时候|时)?/, '');
    if (!/^(?:能听见|听到|听见)?(?:马达|[启起]动机)(?:就|根本|完全|能|在|还是|一直|有声音){0,3}(?:没(?:有)?转|不转动?|不运转|没反应|转得很?慢|转动很?慢|转动?但?发动机没(?:有)?着火?|空转它?没带动发动机)$/.test(subject)) return;
  } else if (report.family === 'lift') {
    if (!/^(?:后面|后边|后头|后面的|后面那个)?(?:农具|犁|提升器|提升臂|三点悬挂|悬挂架?)(?:它|就|一直|有点|老是){0,2}(?:(?:提升|升|抬|提|举)得很?慢|升不起来|不能提升|提不起来|抬不起来|(?:抬|举|升|提)(?:起来|上去|起后|起来后)(?:又|自己|自行|慢慢){0,3}(?:往下(?:掉|落|溜)|下沉|[掉落溜]下去)了?)$/.test(raw)) return;
  } else return;

  return (row: KnowledgeChunk) => row.entryType === '维护/故障知识' &&
    row.diagnosticMetadata?.riskLevel === 'low' && !row.trialSample && !row.singleFaultRow &&
    !row.faultCodes?.length && hasObservation(cues, row.text);
}

/** Keep the full router assessment. This projection can remove unrelated
 * suggestions from a local reply, never promote or introduce evidence. */
export function observationEvidence(rows: KnowledgeChunk[], route: CoordinationDecision,
  matches: (row: KnowledgeChunk) => boolean) {
  if (route.route !== 'local' || route.riskLevel === 'high' || route.reason !== 'local_requested' &&
      route.reason !== 'llm_not_configured' && route.reason !== 'direct_reference' && route.reason !== 'server_local_only') return;
  const eligible = new Set(route.candidates?.filter(row =>
    row.riskLevel === 'low' && row.sourceIndexed && row.referenceVerification === 'verified' &&
    row.modelMatch === 'exact' && row.coverage.symptom && !row.excluded &&
    (row.relevance.level === 'high' || row.relevance.level === 'medium')).map(row => row.entryId));
  const selected = rows.filter(row => row.entryId && eligible.has(row.entryId) && row.applicability === 'matched' &&
    !row.retrieval?.referenceOnly && row.retrieval?.recall !== 'vector' && matches(row));
  if (!selected.length || route.directEligibleIds?.some(id => !selected.some(row => row.entryId === id))) return;
  return selected;
}

// A short answer to our own observation question adds a condition, not
// a second fault. Keep only closed replies following a known symptom.
// A correction, code, manual request, operation or new symptom must go
// through ordinary retrieval and risk checks instead.
export function observationFollowUp(report: FieldReport | undefined, turns: readonly string[]) {
  if (!report || report.turns < 2 || report.turns > 5 || turns.length < report.turns) return false;
  const [initial, ...details] = turns.slice(-report.turns);
  if (!observationField(report, initial)) return false;
  return details.every(line => {
    const t = line.normalize('NFKC').replace(/[\s,。?!、]/g, '');
    if (/^(?:没留意|不清楚|没看清|冷车就这样|热车才这样|没看到报警|没有报码)$/.test(t)) return true;
    if (report.family === 'start') return /^(?:仪表灯(?:是)?亮的|只?听(?:见|到)(?:哒|咔哒)(?:的)?一声|仪表灯(?:是)?亮的只?听(?:见|到)(?:哒|咔哒)(?:的)?一声|灯光(?:变暗|没变))$/.test(t);
    if (report.family === 'lift') return /^(?:后面挂的农具|后面挂的犁|只有提升慢|其他液压动作也慢|停机后才下沉|运转时也下沉)$/.test(t);
    return false;
  });
}

// Only reached after the exact-model and source checks above. Describe
// what the driver reported separately from any extra condition in print.
export function observationDetail(report: FieldReport, selected: readonly KnowledgeChunk[]) {
  const o = report.observed;
  if (report.family === 'start' && o.crank) {
    const label = o.crank === '起动机未转' || o.crank === '起动机没有转动迹象'
      ? '打火时起动机没转' : o.crank;
    return { label };
  }
  if (report.family !== 'lift' || !o.motion) return;
  const label = '农具' + o.motion;
  if (o.motion !== '升起后自行下沉') return { label: '悬挂' + o.motion };
  const caution = '请远离悬起的农具和下落范围，不要重新举升来验证。';
  const conditions = selected.map(row => /^- 故障现象：(.+)$/m.exec(row.text)?.[1]?.trim().replace(/。$/, ''));
  const first = conditions[0];
  if (!first || !conditions.every(item => item === first) ||
      !/^农具提升后频繁点头，停机后沉降快$/.test(first)) return { label, caution };
  return {
    label, caution, condition: first,
    question: !o.when ? {
      text: '只回想当时的情况，是停机后才下沉，还是发动机运转时也往下掉？',
      options: ['停机后才下沉', '运转时也下沉', '没留意'],
    } : undefined,
  };
}

const sameIds = (a?: string[], b?: string[]) =>
  JSON.stringify(a?.slice().sort()) === JSON.stringify(b?.slice().sort());

/**
 * Reorder only comparable, already admitted local evidence. Selection and
 * risk attribution depend on order in several router paths, so validate the
 * proposed ordering and commit it atomically with the revised decision.
 */
export function rankOperatorEvidence(input: DiagnosisRouterInput, original: CoordinationDecision,
  report: FieldReport): CoordinationDecision {
  const { retrieved } = input;
  if (fieldDanger(report) || original.route !== 'local' || original.riskLevel === 'high' || retrieved.length < 2 ||
      original.candidates?.length !== retrieved.length) return original;
  const cues = observationKeys(report);
  if (cues.length < 2) return original;
  const groups = new Map<KnowledgeChunk, string>();
  const direct = new Set(original.directEligibleIds);
  const reference = new Set(original.referenceOnlyIds);
  original.candidates.forEach((assessment, i) => {
    const row = retrieved[i];
    // A symptom-only row can clarify what was seen but cannot support a
    // repair. Keep these references in their own positions and never let
    // the new ordering turn a partial answer into a direct one.
    const level = assessment.relevance.level;
    const allowed = !!row.entryId && (assessment.directEligible
      ? direct.has(row.entryId) && level === 'high'
      : reference.has(row.entryId) && !direct.has(row.entryId) && assessment.coverage.symptom &&
        (level === 'high' || level === 'medium'));
    if (allowed && !assessment.excluded && assessment.referenceVerification === 'verified' &&
        assessment.riskLevel === 'low' && assessment.modelMatch === 'exact' && assessment.sourceIndexed &&
        row.entryType === '维护/故障知识' && !row.singleFaultRow && !row.faultCodes?.length && !row.trialSample &&
        row.applicability === 'matched' && !row.retrieval?.referenceOnly && row.retrieval?.recall !== 'vector' &&
        row.sourceId && row.version && row.entryId === assessment.entryId) {
      groups.set(row, JSON.stringify([row.sourceId, row.version, row.retrieval?.tier, assessment.coverage,
        assessment.riskLevel, level, assessment.directEligible, row.scopeBoundary]));
    }
  });
  if (groups.size < 2) return original;
  const proposed = retrieved.slice();
  prioritizeObservations(proposed, cues, row => groups.get(row), row => row.relevance?.score ?? 0);
  if (proposed.every((row, i) => row === retrieved[i])) return original;
  const next = decideCoordination({ ...input, retrieved: proposed });
  if (next.route !== original.route || next.reason !== original.reason || next.riskLevel !== original.riskLevel ||
      next.evidenceLevel !== original.evidenceLevel || next.retrievalOutcome !== original.retrievalOutcome ||
      !sameIds(next.knowledgeIds, original.knowledgeIds) || !sameIds(next.referenceOnlyIds, original.referenceOnlyIds) ||
      !sameIds(next.directEligibleIds, original.directEligibleIds) ||
      !sameIds(next.excludedKnowledgeIds, original.excludedKnowledgeIds)) return original;
  retrieved.splice(0, retrieved.length, ...proposed);
  return next;
}
