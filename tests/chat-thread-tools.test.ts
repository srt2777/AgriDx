import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findInThread, threadReport } from '../src/features/chat/thread-tools';
import { readMemoryOverview, readSessionDetail } from '../src/features/chat/memory-response';
import type { ChatMessage } from '../src/features/chat/session';

const source = {
  source: 'internal/reference.md', entryId: 'KB-JD-027', sourceId: 'SRC-OMSU-001',
  heading: '空载能提升', sourceTitle: '操作手册', version: 'OMSU47928 I8', locator: 'PDF 第136页',
  usage: 'answer-evidence' as const, status: '已核验', scopeBoundary: '限亚洲版', models: ['3045B'],
  faultCodes: ['SPN 123 FMI 4'],
};
const messages: ChatMessage[] = [
  { id: 'hidden-meta-1', role: 'user', content: '挂上农具就升不起来了' },
  { id: 'hidden-meta-2', role: 'assistant', content: '检查液压油温。', knowledgeSources: [
    source, { ...source }, { ...source, entryId: 'KB-X-222', sourceId: 'OTHER',
      heading: '另一个印次', applicability: 'pending', locator: '第42页' },
  ], provider: 'knowledge-base', localSummary: 'internal note' },
  { id: 'hidden-meta-3', role: 'error', content: 'system failure' },
  { id: 'hidden-meta-4', role: 'loading', content: 'saving' },
];

test('查找只定位对话与证据，容忍全角、空格和大小写，同一条只定位一次', () => {
  for (const q of ['ＫＢ－ｊｄ－０２７', 'src-omsu', '3045b', 'ＯＭＳＵ47928I8', 'SPN123FMI4', '第 136 页', '限亚洲']) {
    assert.deepEqual(findInThread(messages, q), [1], q);
  }
  assert.deepEqual(findInThread(messages, '农 具'), [0]);
  for (const q of ['   ', 'system', 'saving', 'internal', 'hidden-meta']) assert.deepEqual(findInThread(messages, q), []);
});

test('对话交接保留答复、证据版本、适用条件与参考资料区别，排除会话标识和内部信息', () => {
  const out = threadReport(messages, zh => zh);
  for (const term of ['挂上农具', '检查液压油温', '操作手册', 'OMSU47928 I8', '第136页', '已核验',
    '限亚洲版', 'SRC-OMSU-001', '仅供参考', '答复依据']) assert.ok(out.includes(term), term);
  assert.equal(out.split('KB-JD-027').length, 2);
  assert.doesNotMatch(out, /hidden-meta|internal|knowledge-base|saving|system failure/);
  const english = threadReport(messages, (_, en) => en);
  assert.match(english, /Cited evidence/);
  assert.match(english, /Reference only/);
});

test('错误或错绑的诊断记忆不能进入会话，空列表与合法历史仍可读取', () => {
  const device = { id: 'device-1', name: '拖拉机', machineType: '拖拉机', brand: '东方红', model: 'LF804S',
    hours: null, notes: '', updatedAt: '2026-12-28' };
  const session = { id: 's1', deviceId: device.id, title: '起动', progress: '', summary: '', revision: 0, updatedAt: '2026-12-28' };
  const overview = { devices: [device], sessions: [session] };
  const detail = { ...session, device, messages: [{ id: 'm1', role: 'user', content: '无法起动', createdAt: '2026-12-28' }] };
  assert.deepEqual(readMemoryOverview({ devices: [], sessions: [] }), { devices: [], sessions: [] });
  assert.deepEqual(readMemoryOverview(overview), overview);
  assert.deepEqual(readSessionDetail(detail, 's1', device.id), detail);
  for (const invalid of [null, { ok: true }, { devices: [null], sessions: [] }, { ...overview, devices: [] },
    { ...overview, sessions: [session, session] }, { ...overview, devices: [{ ...device, name: {} }] }]) {
    assert.throws(() => readMemoryOverview(invalid));
  }
  assert.throws(() => readSessionDetail(detail, 's2'));
  assert.throws(() => readSessionDetail(detail, 's1', 'other'));
  assert.throws(() => readSessionDetail({ ...detail, device: { ...device, id: 'other' } }, 's1'));
  assert.throws(() => readSessionDetail({ ...detail, messages: [null] }, 's1'));
});
