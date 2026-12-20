import { FEEDBACK_REASONS, VOTE_LIFETIME, rankAnswerStyles, type AnswerVote, type FeedbackReason } from '../../../agent/learning/answer-rewards';
import { ANSWER_TOPICS, answerTopic, isAnswerStyle, type AnswerTopic } from '../../../shared/answer-preference';

export const ANSWER_VOTES_KEY = 'agridx-answer-feedback-v1';
export const FEEDBACK_CHANGE = 'agridx-answer-feedback-change';
export const VOTE_LIMIT = 160;

interface StoredVote extends AnswerVote { id: string }
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const validId = (s: unknown): s is string => typeof s === 'string' && /^(?:msg_\d{10,16}_[a-z0-9]{1,12}|turn_[0-9a-f]{32})$/.test(s);
export function readVotes(storage: StorageLike, now: number): StoredVote[] {
  const data = storage.getItem(ANSWER_VOTES_KEY);
  if (!data || data.length > 48_000) return [];
  let items: unknown;
  try { items = JSON.parse(data); } catch { return []; }
  if (!Array.isArray(items)) return [];
  const latest = new Map<string, StoredVote>();
  for (const item of items.slice(-VOTE_LIMIT)) {
    if (!item || !validId(item.id) || !isAnswerStyle(item.style) || !ANSWER_TOPICS.includes(item.topic) ||
        !FEEDBACK_REASONS.includes(item.reason) || !Number.isSafeInteger(item.at) ||
        item.at > now || now - item.at >= VOTE_LIFETIME) continue;
    const { id, at, topic, style, reason } = item;
    // Do not echo unrecognised fields (including any content from an older schema).
    latest.set(id, { id, at, topic, style, reason });
  }
  return [...latest.values()];
}

export function updateVote(storage: StorageLike, id: string, vote: Omit<AnswerVote, 'at'> | null, now: number) {
  if (!validId(id) || !Number.isSafeInteger(now) || now <= 0) return false;
  const votes = readVotes(storage, now).filter(item => item.id !== id);
  if (vote) {
    if (!isAnswerStyle(vote.style) || !ANSWER_TOPICS.includes(vote.topic) || !FEEDBACK_REASONS.includes(vote.reason)) return false;
    votes.push({ id, at: now, topic: vote.topic, style: vote.style, reason: vote.reason });
  }
  if (votes.length) storage.setItem(ANSWER_VOTES_KEY, JSON.stringify(votes.slice(-VOTE_LIMIT)));
  else storage.removeItem(ANSWER_VOTES_KEY);
  return true;
}

export function currentVote(id: string, topic: AnswerTopic): FeedbackReason | undefined {
  try { return readVotes(window.localStorage, Date.now()).find(item => item.id === id && item.topic === topic)?.reason; }
  catch { return undefined; }
}

/** Only a fixed style enum can leave the browser. Votes are not chat messages. */
export function preferredAnswerStyle(question: string) {
  try {
    const now = Date.now();
    const { style } = rankAnswerStyles(answerTopic(question), readVotes(window.localStorage, now), now);
    return style === 'balanced' ? undefined : style;
  } catch { return undefined; }
}
