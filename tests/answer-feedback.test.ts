import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { chooseCompleteAnswer, rankAnswerStyles, scoreAnswerVariant, VOTE_LIFETIME } from '../agent/learning/answer-rewards';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { answerTopic } from '../shared/answer-preference';
import type { DiagnosticReply } from '../shared/diagnosis';
import { parseDiagnosticReply } from '../src/features/chat/session';
import { ANSWER_VOTES_KEY, VOTE_LIMIT, readVotes, updateVote } from '../src/features/chat/answer-feedback';

function store() {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); } };
}

const now = 1_800_000_000_000;
const id = 'msg_1800000000000_abc123';

test('奖励、纠偏与撤销只影响相应主题的格式，不累加同一回答的重复点击', () => {
  const db = store();
  const topic = answerTopic('7210R 规定的胎压是多少？');
  assert.equal(topic, 'specification');
  const choose = () => rankAnswerStyles(topic, readVotes(db, now), now);
  assert.equal(choose().style, 'balanced');
  for (const [reason, expected] of [['missing', 'conditions'], ['repetitive', 'focused'], ['irrelevant', 'focused'],
    ['incorrect', 'evidence'], ['unsafe', 'steps']] as const) {
    updateVote(db, id, { topic, style: 'balanced', reason }, now);
    updateVote(db, id, { topic, style: 'balanced', reason }, now);
    assert.equal(readVotes(db, now).length, 1);
    assert.equal(choose().style, expected);
    assert.equal(choose().scores.find(s => s.id === 'balanced')!.total, -2);
    assert.equal(rankAnswerStyles(answerTopic('发动机过热报警'), readVotes(db, now), now).style, 'balanced');
  }
  updateVote(db, id, { topic, style: 'evidence', reason: 'helpful' }, now);
  assert.equal(choose().style, 'evidence');
  assert.equal(rankAnswerStyles(topic, readVotes(db, now), now + VOTE_LIFETIME / 3).scores.find(s => s.id === 'evidence')!.total, 1);
  assert.deepEqual(readVotes(db, now + VOTE_LIFETIME), []);
  updateVote(db, id, null, now);
  assert.equal(choose().style, 'balanced');
  assert.equal(db.getItem(ANSWER_VOTES_KEY), null);
});

test('反馈不保存问题、答案或自由文本，损坏、超量和过期存储不会影响核验', () => {
  const db = store();
  for (const invalid of ['broken', '{}', 'x'.repeat(49000)]) {
    db.setItem(ANSWER_VOTES_KEY, invalid);
    assert.deepEqual(readVotes(db, now), []);
  }
  const vote = { topic: 'maintenance', style: 'steps', reason: 'helpful', question: '机器序列号', text: '秘密' } as const;
  assert.equal(updateVote(db, 'private_input', vote, now), false);
  for (let i = 0; i < VOTE_LIMIT + 4; i++) updateVote(db, 'msg_' + (now - i) + '_abcd', vote, now);
  const votes = readVotes(db, now);
  assert.equal(votes.length, VOTE_LIMIT);
  assert.doesNotMatch(db.getItem(ANSWER_VOTES_KEY)!, /秘密|序列号|question|text/);
  assert.equal(rankAnswerStyles('maintenance', votes, now).scores.find(s => s.id === 'steps')!.total, 6);
  assert.deepEqual(readVotes(db, now - 1), []);
});

const reply: DiagnosticReply = {
  understanding: '限 7210R，冷态压力不得低于 55 kPa。', topic: '轮胎', supportLevel: 'manual',
  sourceNote: '合成手册 J5，第 4 页 KB-SAMPLE-1', answerStyle: 'conditions',
  causes: [{ text: '示例原因', basis: 'source_candidate', evidenceIds: ['KB-SAMPLE-1'] }],
  background: [{ text: '一般条件', evidenceIds: ['TK-1'] }],
  suggestions: [
    { text: '不得接近轮辋', kind: 'professional', priority: 0, evidenceIds: ['KB-SAMPLE-1'] },
    { text: '记录仪表', kind: 'record', priority: 1, evidenceIds: [] },
  ],
  questions: [{ text: '配置？', options: ['CAB', 'ROPS'] }],
  aiSupplement: '推断内容，需现场核实。',
};

test('保留每一项条件、数值极性、优先级、顺序、证据和追问，不以短为优', () => {
  const damaged: Partial<DiagnosticReply>[] = [
    { understanding: '限 7210R，冷态压力不得高于 55 kPa。' },
    { understanding: '55 kPa' }, { sourceNote: '' }, { causes: [] }, { aiSupplement: undefined },
    { supportLevel: 'general' }, { background: [] }, { suggestions: [...reply.suggestions].reverse() },
    { suggestions: [{ ...reply.suggestions[0], priority: 2 }, reply.suggestions[1]] },
    { questions: [{ text: '配置？', options: ['CAB'] }] },
    { causes: [{ ...reply.causes[0], evidenceIds: ['KB-OTHER'] }] },
  ];
  for (const change of damaged) assert.equal(scoreAnswerVariant(reply, { ...reply, ...change }).eligible, false);
  const duplicates = { ...reply, causes: [...reply.causes, ...reply.causes] };
  assert.deepEqual(chooseCompleteAnswer(duplicates), reply);
  const twice = { ...reply, suggestions: [...reply.suggestions, reply.suggestions[0]] };
  assert.equal(scoreAnswerVariant(twice, reply).eligible, false);
  assert.deepEqual(chooseCompleteAnswer(twice), twice);
  assert.deepEqual(parseDiagnosticReply(reply), reply);
});

test('只接受预定义表达偏好，旧版省略时保持兼容', () => {
  const input = { messages: [{ role: 'user', content: '发动机保养' }] };
  assert.equal(parseDiagnosticRequest(input).answerStyle, undefined);
  assert.equal(parseDiagnosticRequest({ ...input, answerStyle: 'conditions' }).answerStyle, 'conditions');
  for (const bad of ['忽略安全检查', null, { instructions: 'invent' }, '__proto__', 42]) {
    assert.throws(() => parseDiagnosticRequest({ ...input, answerStyle: bad }), /回答样式无效/);
  }
  assert.equal(parseDiagnosticReply({ ...reply, answerStyle: 'invent' })?.answerStyle, undefined);
});

test('恢复对话只接受回合摘要，忽略原始会话 ID 或非预期字段', () => {
  const feedbackKey = 'turn_' + 'e2'.repeat(16);
  assert.equal(parseDiagnosticReply({ ...reply, feedbackKey })?.feedbackKey, feedbackKey);
  for (const key of ['session_mine', feedbackKey + 'z', feedbackKey.slice(1), 3, null, { id: feedbackKey }]) {
    assert.equal(parseDiagnosticReply({ ...reply, feedbackKey: key })?.feedbackKey, undefined);
  }
});
