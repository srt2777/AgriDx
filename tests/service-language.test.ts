import assert from 'node:assert/strict';
import test from 'node:test';
import { symptoms } from '../shared/service-symptoms';
import { createDiagnosticService } from '../server/diagnosis/service';
import type { DiagnosticRequest } from '../server/diagnosis/request';
import { englishIntake, serviceLanguage } from '../server/diagnosis/service-language';

type History = DiagnosticRequest['history'];
const diagnose = createDiagnosticService({
  hasAnyConfigured: () => false, chat: async () => { throw new Error('unexpected provider request'); },
}, { config: { logDecisions: false }, retrieve: () => [] });

async function talk(...messages: string[]) {
  const history: History = [];
  const turns = [];
  for (const content of messages) {
    history.push({ role: 'user', content });
    const original = structuredClone(history);
    const result = await diagnose({ diagnosisMode: 'knowledge_only', history });
    assert.deepEqual(history, original);
    assert.equal(result.diagnosisTrace?.aiAttempts, 0);
    const reply = result.diagnosticReply!;
    history.push({ role: 'assistant', content: result.choices[0].message.content });
    turns.push({ reply, route: result.coordination?.route, sources: result.knowledgeSources, history });
  }
  return turns[turns.length - 1];
}

const drift = 'My Honghu T70 position is drifting.';
const charge = 'My Honghu T70 will not charge.';

test('14 个中英文入口逐一走本地对话，选项不充当检测结论，保留提问、风险和图示指向', async () => {
  const rows = Object.values(symptoms).flat();
  assert.equal(rows.length, 14);
  for (const { question: [zh, en] } of rows) {
    const original = await talk(zh);
    const english = await talk(en);
    assert.doesNotMatch(JSON.stringify(english.reply), /[\u3400-\u9fff]/, en);
    assert.equal(english.route, original.route, en);
    assert.equal(english.reply.questions.length, original.reply.questions.length, en);
    assert.deepEqual(english.reply.illustration, original.reply.illustration, en);
    const options = english.reply.questions[0]?.options ?? [];
    const chinese = original.reply.questions[0]?.options ?? [];
    assert.equal(options.length, chinese.length, en);
    for (const [index, answer] of options.entries()) {
      const chosen = await talk(en, 'Follow-up: ' + answer);
      const reference = await talk(zh, '补充：' + chinese[index]);
      assert.equal(chosen.route, reference.route, answer);
      assert.deepEqual(chosen.reply.illustration, reference.reply.illustration, answer);
      assert.equal(chosen.reply.questions.length, reference.reply.questions.length, answer);
      assert.doesNotMatch(JSON.stringify(chosen.reply), /[\u3400-\u9fff]/, answer);
    }
  }
});

test('English changes of motion, people in the path and uncertain replies keep safety ahead of the cutaway', async () => {
  const stopped = await talk(drift, 'Both stopped');
  assert.equal(stopped.reply.illustration?.section, 'navigation');
  for (const report of ['Both stopped?', 'It started moving again', 'The tractor stopped.', 'They stopped?',
    'Still moving', 'The implement is still moving', 'I cannot confirm', 'I can’t see it', 'Cannot confirm',
    'Both stopped, but the implement is spinning', 'Can I restart it?', 'Someone is in front.']) {
    const result = await talk(drift, 'Both stopped', report);
    assert.equal(result.route, 'safe', report);
    assert.equal(result.reply.illustration, undefined, report);
    assert.deepEqual(result.sources, [], report);
    assert.match(result.reply.understanding, /machine|ahead|suspended/, report);
    assert.doesNotMatch(JSON.stringify(result.reply), /[\u3400-\u9fff]/, report);
  }
  for (const report of ['No', 'Not yet', 'I am not sure', 'Both stopped?']) {
    const result = await talk(drift, report);
    assert.match(result.reply.understanding, /Do not approach/, report);
    assert.equal(result.reply.illustration, undefined, report);
  }
  const person = await talk(drift + ' Someone is in front.');
  assert.match(person.reply.understanding, /Warn those ahead/);
  assert.equal(person.reply.questions.length, 0);
});

test('charging smoke or heat is an emergency even as a short English follow-up', async () => {
  for (const phrase of ['The charger is smoking.', 'I see smoke', 'Smoke from the battery', 'The plug is hot', 'The charger is hot.']) {
    const result = await talk(charge, phrase);
    assert.equal(result.route, 'safe', phrase);
    assert.equal(result.reply.illustration, undefined, phrase);
    assert.match(result.reply.understanding, /fire service|emergency services/i, phrase);
    assert.doesNotMatch(JSON.stringify(result.reply), /[\u3400-\u9fff]/, phrase);
  }
  for (const answer of ['Everyone is clear', 'Not yet']) {
    const result = await talk(charge, 'The battery is smoking.', answer);
    assert.equal(result.route, 'safe', answer);
    assert.match(result.reply.understanding, /fire service/i);
    assert.equal(result.reply.illustration, undefined);
  }
});

test('Only known prompts and full answers are normalized. Unknown qualifiers, new identities and provider text survive', async () => {
  for (const content of ['Both stopped', 'I have a Honghu generator', 'My Honghu T70 position is drifting, model T80.',
    'My Honghu T70 will not charge in rain.', 'They suggested a John Deere.']) {
    assert.deepEqual(serviceLanguage([{ role: 'user', content }]), { history: [{ role: 'user', content }], english: false });
  }
  const { history, reply } = await talk(drift);
  for (const content of ['Both stopped but the other machine is on fire', '这台是久保田', 'My John Deere 6M-2104 will not start in snow.']) {
    const next = serviceLanguage([...history, { role: 'user', content }]);
    assert.equal(next.english, false);
    assert.equal(next.history.at(-1)?.content, content);
  }
  const other = serviceLanguage([...history, { role: 'user', content: '换一台，久保田' },
    { role: 'user', content: 'Both stopped' }]);
  assert.equal(other.history.at(-1)?.content, 'Both stopped');
  const safety = { ...reply, understanding: reply.understanding + '另有紧急风险。' };
  assert.equal(englishIntake(safety), safety);
  const turns = (await talk('My John Deere 6M-2104 will not start.', 'Slow cranking')).history;
  const result = serviceLanguage([...turns, { role: 'user', content: 'G4, manual OMAL249104, serial 100003' }]);
  assert.equal(result.history.at(-1)?.content, 'G4手册OMAL249104整机序列号100003');
  assert.equal(turns[0].content, 'My John Deere 6M-2104 will not start.');
});
