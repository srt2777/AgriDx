import type { DiagnosticReply } from '../../shared/diagnosis';
import { ANSWER_STYLES, type AnswerStyle, type AnswerTopic } from '../../shared/answer-preference';
import { scoreTrajectoryGroup } from './reward';

export const FEEDBACK_REASONS = ['helpful', 'missing', 'irrelevant', 'repetitive', 'incorrect', 'unsafe'] as const;
export type FeedbackReason = typeof FEEDBACK_REASONS[number];
export interface AnswerVote {
  topic: AnswerTopic;
  style: AnswerStyle;
  reason: FeedbackReason;
  at: number;
}

const alternatives: Record<Exclude<FeedbackReason, 'helpful'>, AnswerStyle> = {
  missing: 'conditions', irrelevant: 'focused', repetitive: 'focused', incorrect: 'evidence', unsafe: 'steps',
};
export const VOTE_LIFETIME = 90 * 86_400_000;

/** Learn the presentation preference separately for each kind of question.
 * Same-answer replacements and undo are handled by the bounded browser store. */
export function rankAnswerStyles(topic: AnswerTopic, votes: readonly AnswerVote[], now: number) {
  const items = ANSWER_STYLES.map(id => {
    let total = 0;
    for (const vote of votes) {
      const age = now - vote.at;
      if (vote.topic !== topic || !Number.isFinite(age) || age < 0 || age >= VOTE_LIFETIME) continue;
      const weight = 2 ** (-age / (30 * 86_400_000));
      if (id === vote.style) total += (vote.reason === 'helpful' ? 2 : -2) * weight;
      // A complaint gives a weak preference for the corresponding alternative,
      // never a reward for repeating the policy that received the complaint.
      else if (vote.reason !== 'helpful' && alternatives[vote.reason] === id) total += weight;
    }
    return { id, total: Math.max(-6, Math.min(6, total)) };
  });
  const group = scoreTrajectoryGroup(topic, items);
  return { style: items.find(item => item.id === group.bestId)?.id ?? 'balanced', scores: group.scores };
}

/** Identity includes role, polarity, units, evidence, priority and options.
 * Preserve the original text, including its internal whitespace and Markdown.
 * Merely matching a number does not preserve what that number measures. */
const key = (value: unknown) => JSON.stringify(value);
const unique = <T>(items: readonly T[]): T[] => {
  const seen = new Set<string>();
  return items.filter(item => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

// Repeating an instruction after another step can be intentional. Collapse
// only adjacent identical instructions, preserving any return to a step.
const distinctSteps = (reply: DiagnosticReply) => reply.suggestions.filter((item, index, items) =>
  !index || key(item) !== key(items[index - 1]));

function units(reply: DiagnosticReply): string[] {
  return [
    key(['topic', reply.topic]), key(['understanding', reply.understanding]), key(['support', reply.supportLevel]),
    key(['source', reply.sourceNote]), key(['supplement', reply.aiSupplement]),
    ...(reply.background ?? []).map(item => key(['background', item.text, item.evidenceIds])),
    ...reply.causes.map(item => key(['cause', item.text, item.basis, item.evidenceIds])),
    ...reply.suggestions.map(item => key(['step', item.text, item.kind, item.priority, item.evidenceIds])),
    ...reply.questions.map(item => key(['question', item.text, item.options])),
  ];
}

/** Reference is the already checked local/guarded reply, never a user vote.
 * This checks conservation of content, not the truth of the upstream answer. */
export function scoreAnswerVariant(reference: DiagnosticReply, candidate: DiagnosticReply) {
  const expected = unique(units(reference));
  const actual = units(candidate);
  const ordered = unique(actual);
  const before = new Set(expected);
  const after = new Set(ordered);
  const omissions = expected.filter(item => !after.has(item)).length;
  const additions = ordered.filter(item => !before.has(item)).length;
  const reordered = !omissions && !additions && expected.some((item, i) => ordered[i] !== item);
  const changesSequence = key(distinctSteps(reference)) !== key(distinctSteps(candidate));
  const duplicates = actual.length - after.size;
  const eligible = !omissions && !additions && !reordered && !changesSequence;
  const completeness = eligible ? 6 : -6 * (omissions + additions + Number(reordered || changesSequence));
  const traceability = reference.sourceNote.trim() && reference.sourceNote === candidate.sourceNote ? 2 : 0;
  return { eligible, omissions, additions, reordered, changesSequence, duplicates, completeness, traceability,
    total: completeness + traceability - Math.min(duplicates, 4) };
}

/** Rank alternative renderings of one checked answer, with no generation
 * request and no mutation of retrieval results. Ties retain the original. */
export function chooseCompleteAnswer(original: DiagnosticReply): DiagnosticReply {
  const distinct: DiagnosticReply = {
    ...original,
    ...(original.background ? { background: unique(original.background) } : {}),
    causes: unique(original.causes), suggestions: distinctSteps(original), questions: unique(original.questions),
  };
  const candidates = [original, distinct];
  const scores = candidates.map((candidate, index) => ({ id: String(index), ...scoreAnswerVariant(original, candidate) }))
    .filter(score => score.eligible);
  const selected = scoreTrajectoryGroup('checked-answer', scores);
  return candidates[Number(selected.bestId)] ?? original;
}
