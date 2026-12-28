import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_FOLDED_ANSWER_EXTRAS, isAnswerExtraFoldedByDefault, separateServiceNotice } from '../src/features/chat/presentation';

const chatPageSource = readFileSync(new URL('../src/pages/ChatPage/ChatPage.tsx', import.meta.url), 'utf8');

test('回答附带信息默认折叠，回答正文保持可见', () => {
  // 折叠的是依据类附带信息：通用原理参考、依据行、来源说明。
  assert.deepEqual([...DEFAULT_FOLDED_ANSWER_EXTRAS], ['background', 'evidence-line', 'source-note']);
  for (const section of DEFAULT_FOLDED_ANSWER_EXTRAS) {
    assert.equal(isAnswerExtraFoldedByDefault(section), true, `${section} 默认应折叠`);
  }
  // 回答正文本身（理解、可能原因、建议、追问）不在折叠清单里。
  for (const section of ['understanding', 'causes', 'suggestions', 'questions', 'ai-supplement']) {
    assert.equal(isAnswerExtraFoldedByDefault(section), false, `${section} 默认应直接显示`);
  }
  assert.equal(isAnswerExtraFoldedByDefault('unknown-section'), false);
});

test('对话页不再按条件自动展开通用原理参考', () => {
  // 旧逻辑：没有原因/建议/AI 补充时自动展开；新规则：默认一律折叠，用户手动展开。
  assert.equal(chatPageSource.includes('open={!reply.causes.length'), false);
  assert.equal(chatPageSource.includes("open={!reply.causes.length && !reply.suggestions.length && !reply.aiSupplement}"), false);
  assert.equal(
    chatPageSource.includes("isAnswerExtraFoldedByDefault('background')"),
    true,
    '通用原理参考的折叠状态应由展示规则函数决定',
  );
});

test('依据行与来源说明收进依据折叠区，默认不可见', () => {
  const evidenceDetailsIndex = chatPageSource.indexOf('className="chat-evidence mt-4');
  assert.notEqual(evidenceDetailsIndex, -1, '应保留“查看依据与核对项”折叠区');
  const evidenceLineIndex = chatPageSource.indexOf("t('依据：'");
  assert.ok(evidenceLineIndex > evidenceDetailsIndex, '“依据：”行应在依据折叠区内部');
  const sourceNoteIndex = chatPageSource.indexOf('compactLegacyGeneralSourceNote(reply.sourceNote)');
  assert.ok(sourceNoteIndex > evidenceDetailsIndex, '来源说明应在依据折叠区内部');
});

test('回答正文仍在折叠区之外默认显示', () => {
  const evidenceDetailsIndex = chatPageSource.indexOf('className="chat-evidence mt-4');
  for (const marker of ['{finding}', "t('可能原因，仍需核实'", "t('建议先做'", "t('再确认一下'"]) {
    const index = chatPageSource.indexOf(marker);
    assert.notEqual(index, -1, `应保留正文部分：${marker}`);
    assert.ok(index < evidenceDetailsIndex, `正文部分应在折叠区之前：${marker}`);
  }
});

test('同册共同适用范围只展示一次，保留小数、不同配置和所有例外', async () => {
  const { compactAnswerBoundaries } = await import('../src/features/chat/presentation');
  const prefix = '限 7210R，J5 版，序列号 080001 起。';
  const a = prefix + '钢轮限 2.5 m。';
  const b = prefix + '铸轮限 2.55 m。不得混用。';
  assert.deepEqual(compactAnswerBoundaries([a,b,b].join('\n'), ''), [a, '铸轮限 2.55 m。不得混用。']);
  assert.deepEqual(compactAnswerBoundaries([a,b].join('\n'), a), ['铸轮限 2.55 m。不得混用。']);
  assert.deepEqual(compactAnswerBoundaries('仅限 A。不得拆装。\n仅限 B。不得拆装。', ''), ['仅限 A。不得拆装。', '仅限 B。不得拆装。']);
});

test('只拆出已知的尾部服务状态，保留原结论、风险和完整配置', () => {
  const finding = '限 OMAL219616 L4 版本 1。单胎轮距小于 1520 mm 禁止运行。';
  const notice = '当前服务端未配置外部 AI 密钥，本次没有调用外部模型。';
  assert.deepEqual(separateServiceNotice(finding + ' ' + notice), { finding, notice });
  for (const text of [notice, finding, notice + finding, finding + '当前服务端未配置外部 AI 密钥，请核对。']) {
    assert.deepEqual(separateServiceNotice(text), { finding: text });
  }
});

test('仅在同版手册增列具体机型且连续条件逐字一致时合并范围', async () => {
  const { compactAnswerBoundaries } = await import('../src/features/chat/presentation');
  const common = 'OMSU47928 I8 亚洲、出口目录中文本';
  const restrictions = '不含同马力其他车、3B 系列或自行改装结构。仅适用手册所述配置。';
  const verify = '需结合检查结果区分，不能据此调节或换件。';
  const a = common + '。' + restrictions + verify;
  const b = '限' + common + '，3045B、3050B。' + restrictions;
  assert.deepEqual(compactAnswerBoundaries(a + '\n' + b, ''), [b + verify]);
  assert.deepEqual(compactAnswerBoundaries(b + '\n' + a, ''), [b + verify]);
  for (const other of [b.replace('I8', 'I5'), b + '限双胎。', b.replace('3B', '5B')]) {
    assert.deepEqual(compactAnswerBoundaries(a + '\n' + other, ''), [a, other]);
  }
});

test('原表来源只折叠可逐字核对的重复范围，不吞掉另一配置或补充条件', async () => {
  const { compactAnswerBoundaries } = await import('../src/features/chat/presentation');
  const base = '原始配置；国四改款另核';
  const models = '型号：LF804S、LF904S。';
  const extra = '限机械换挡。';
  const text = [base, '- ' + models, '- 仅适用：' + base + '。', base + '；' + extra].join('\n');
  assert.deepEqual(compactAnswerBoundaries(text, '适用条件为' + extra), [models, base]);
  assert.deepEqual(compactAnswerBoundaries(text, '限其他机型。'), [models, base, extra]);
  assert.ok(compactAnswerBoundaries(text.replace('仅适用：', '仅适用：限双胎。'), '').join('').includes('限双胎。'));
});
