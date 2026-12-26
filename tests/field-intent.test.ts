import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldIntent } from '../src/pages/ExhibitionPage/field-intent';
import { loadChatSession, MAX_QUESTION_LENGTH, META_KEY } from '../src/features/chat/session';

test('首页故障描述仅预填草稿，保留已有机型且 URL 不含问题', () => {
  const question = '启动冒白烟 & 有异响？';
  const intent = fieldIntent('diagnosis', '  ' + question + '  ');
  assert.equal(intent.path, '/chat');
  const session = loadChatSession(intent.state, {
    getItem: key => key === META_KEY ? JSON.stringify({ model: '2025R' }) : null,
    setItem: assert.fail, removeItem: assert.fail,
  });
  assert.equal(session.draft, question);
  assert.equal(session.context.model, '2025R');
  assert.deepEqual(session.messages, []);
  assert.equal(fieldIntent('diagnosis', '  ').state, undefined);
  const long = '机'.repeat(MAX_QUESTION_LENGTH);
  assert.equal(fieldIntent('diagnosis', long).state?.question, long);
});

test('资料检索只传递一项 q，保留机型和故障码中的符号', () => {
  const query = 'M+ / E#03 &view=graph';
  const intent = fieldIntent('search', query + ' ');
  const [path, params] = intent.path.split('?');
  assert.equal(path, '/knowledge');
  assert.deepEqual([...new URLSearchParams(params)], [['q', query]]);
  assert.equal(intent.state, undefined);
  assert.equal(fieldIntent('search', '  ').path, '/knowledge');
});
