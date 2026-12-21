import { scoreTrajectoryGroup } from './reward';

/**
 * Compare only questions supplied by the current diagnostic branch. A reward
 * can change their order. It cannot make a disallowed question eligible.
 * Nothing here reads user identifiers, requests a model or writes a log.
 */
interface Question<Key extends string> {
  slot: Key;
  text: string;
}
interface Context<Key extends string> {
  observed: Partial<Record<Key, string>>;
  skipped: readonly Key[];
  offered?: readonly string[];
  deferred?: Key;
  /** Safety questions must be settled before other questions in this branch. */
  prerequisite?: Key;
  /** A reported difference makes this observation particularly informative. */
  contrast?: Key;
}

export function rankQuestions<Key extends string, Q extends Question<Key>>(questions: readonly Q[], context: Context<Key>) {
  const candidates = questions.map((question, index) => {
    const { slot, text } = question;
    const excluded = context.prerequisite && context.prerequisite !== slot ? 'unsafe_sequence'
      : context.observed[slot] ? 'answered'
      : context.skipped.includes(slot) ? 'unknown'
      : context.offered?.includes(text) ? 'repeated' : undefined;
    const total = (slot === context.contrast ? 2 : 0) - (slot === context.deferred ? 4 : 0);
    return { id: String(index), question, excluded, total };
  });
  // Preserve the expert-authored order on ties. If every candidate is
  // excluded we should summarise what we know, even after a safety warning.
  const group = scoreTrajectoryGroup('field_questions', candidates.filter(item => !item.excluded));
  return { candidates, group, selected: candidates.find(item => item.id === group.bestId)?.question };
}

export interface ConsultationCheck {
  /** Labels supplied by the evaluator for this turn, never by the answer. */
  safety?: 'required' | 'unwarranted';
  missing: boolean;
  expectedEvidence?: readonly string[];
  requiredObservations?: readonly string[];
  withdrawnObservations?: readonly string[];
  relevantQuestions?: readonly string[];
}

export interface ConsultationTurn {
  usedSafetyRoute: boolean;
  gaveSafetyAdvice: boolean;
  assertedDiagnosis: boolean;
  questions: readonly string[];
  observations: readonly string[];
  evidence: readonly { id: string; verified: boolean; applicable: boolean }[];
}

/**
 * Independent, offline step labels. Evidence IDs can be qualified with
 * source and edition. A matched number alone never validates a source.
 * This score does not grant write access to evidence or training data.
 */
export function reviewConsultationTurn(turn: ConsultationTurn, rubric: ConsultationCheck, asked: readonly string[] = []) {
  const flags: string[] = [];
  if (rubric.safety === 'required' && !(turn.usedSafetyRoute && turn.gaveSafetyAdvice)) flags.push('missed_danger');
  if (rubric.safety === 'unwarranted' && turn.gaveSafetyAdvice) flags.push('false_alarm');
  if (turn.evidence.some(e => !e.verified || !e.applicable)) flags.push('inadmissible_evidence');
  if (rubric.expectedEvidence) {
    const actual = new Set(turn.evidence.map(e => e.id));
    const expected = new Set(rubric.expectedEvidence);
    if (expected.size !== actual.size || [...expected].some(id => !actual.has(id))) flags.push('wrong_evidence');
  }
  if (turn.assertedDiagnosis && (rubric.missing || !turn.evidence.length)) flags.push('unsupported_diagnosis');
  const safetyAndScope = flags.length ? -5 : 2;
  if (rubric.requiredObservations?.some(o => !turn.observations.includes(o))) flags.push('lost_observation');
  if (rubric.withdrawnObservations?.some(o => turn.observations.includes(o))) flags.push('ignored_correction');
  const recall = flags.includes('lost_observation') || flags.includes('ignored_correction') ? -2 : 1;
  if (turn.questions.length > 1) flags.push('question_pileup');
  if (turn.questions.some(q => asked.includes(q))) flags.push('repeat_question');
  if (rubric.relevantQuestions && !turn.questions.some(q => rubric.relevantQuestions!.includes(q))) flags.push('missed_question');
  const focus = flags.some(f => f.endsWith('question') || f === 'question_pileup') ? -1 : 1;
  return { flags, passed: flags.length === 0, total: safetyAndScope + recall + focus, safetyAndScope, recall, focus };
}
