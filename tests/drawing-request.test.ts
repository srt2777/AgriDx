import assert from 'node:assert/strict';
import test from 'node:test';
import { partGuide } from '../shared/section-parts';
import { choices, machineNames, titles } from '../shared/cutaway-guide';
import { drawingRequest } from '../server/diagnosis/drawing-request';
import { createDiagnosticService } from '../server/diagnosis/service';
import type { DiagnosticRequest } from '../server/diagnosis/request';

const diagnose = createDiagnosticService({
  hasAnyConfigured: () => true, chat: async () => { throw new Error('illustration sent to a provider'); },
}, { config: { logDecisions: false }, retrieve() { return []; } });

async function ask(...messages: string[]) {
  const history: DiagnosticRequest['history'] = [];
  const sequence = [];
  for (const content of messages) {
    history.push({ role: 'user', content });
    const response = await diagnose({ diagnosisMode: 'knowledge_only', history });
    assert.equal(response.diagnosisTrace?.aiAttempts, 0, content);
    history.push({ role: 'assistant', content: response.choices[0].message.content });
    sequence.push({ reply: response.diagnosticReply!, sources: response.knowledgeSources, route: response.coordination?.route });
  }
  return sequence.at(-1)!;
}

test('中英文展机、总成和零件全称可以从自然看图命令直达，图示不建立维修证据', () => {
  for (const machine of ['6m', 't70'] as const) for (const section of choices[machine]) {
    for (const piece of [undefined, ...Object.values(partGuide[section])]) {
      const topic = titles[section];
      for (const content of [
        '给我看看' + machineNames[machine][0] + '的' + topic[0] + (piece ? '里面的' + piece.label[0] : '') + '剖面图',
        'Show me the ' + machineNames[machine][1] + ' ' + topic[1] + (piece ? ' ' + piece.label[1] : '') + ' cutaway.',
      ]) {
        const r = drawingRequest([{ role: 'user', content }], {});
        assert.deepEqual(r?.illustration, { machine, section, ...(piece ? { piece: piece.id } : {}) }, content);
        assert.equal(r?.supportLevel, 'none');
        assert.deepEqual(r.suggestions, []);
        assert.deepEqual(r.causes, []);
      }
    }
  }
});

test('口述部件俗名和问题后的“有图吗”沿用同一台车，明确换车后改看新机型', async () => {
  for (const [phrase, section, piece] of [
    ['给我看看约翰迪尔6M-2104的液压阀里的阀芯', 'valve', 'spool'],
    ['我想看看6M-2104驾驶室的操控杆', 'console', 'lever'],
    ['6M2104 水箱剖面图', 'cooling', 'radiator'],
    ['6M 2104 的螺孔在哪儿，能看看结构图吗', 'fastener', 'boss'],
    ['鸿鹄T70，那个板子给我看看呗', 'board', 'substrate'],
    ['给我看一下鸿鹄 T70 的电机转子', 'motor', 'rotor'],
    ['鸿鹄T70的电池包里面是什么样的', 'battery', 'cells'],
  ] as const) {
    const { reply, sources } = await ask(phrase);
    assert.equal(reply.illustration?.section, section, phrase);
    assert.equal(reply.illustration?.piece, piece, phrase);
    assert.deepEqual(sources, []);
    assert.match(reply.sourceNote, /原理示意/);
  }
  const power = await ask('鸿鹄 T70，充不进电', '有图吗');
  assert.equal(power.reply.illustration?.piece, 'leads');
  const starter = await ask('约翰迪尔6M-2104马达不转', '有图吗');
  assert.equal(starter.reply.illustration?.section, 'starter');
  const changed = await ask('鸿鹄 T70，充不进电', '换个车，约翰迪尔6M-2104的马达剖面图');
  assert.deepEqual(changed.reply.illustration, { machine: '6m', section: 'starter' });
});

test('同名 T70、泛称传感器与不同厂家不能猜图。下一轮回答后才能进入明确的图示', async () => {
  const request = 'T70 电池剖面图';
  const first = await ask(request);
  assert.equal(first.reply.illustration, undefined);
  assert.match(first.reply.questions[0].text, /厂商/);
  assert.equal((await ask(request, '鸿鹄的')).reply.illustration?.section, 'battery');
  assert.equal((await ask(request, '是大疆 T70')).reply.illustration, undefined);
  const sensor = '鸿鹄T70传感器剖面图';
  assert.deepEqual((await ask(sensor)).reply.questions[0].options, ['定位天线', '前向雷达']);
  assert.equal((await ask(sensor, '补充：前向雷达')).reply.illustration?.section, 'radar');
  assert.equal((await ask(sensor, '定位天线')).reply.illustration?.section, 'navigation');
  for (const content of ['大疆T70电机剖图', '久保田6M-2104的马达剖面图', '约翰迪尔6M-1654的起动机剖面图',
    '鸿鹄T70接线图', '6M-2104的螺纹连接扭矩是多少', '鸿鹄T70电池错误码 E013，给我看个结构图',
    '鸿鹄 T70 发动机给我看看', '6M-2104和T70的电池对比图', '这个长啥样']) {
    assert.equal(drawingRequest([{ role: 'user', content }], {}), undefined, content);
  }
  const text = [{ role: 'user' as const, content: '给我看看鸿鹄T70电池包' }];
  assert.equal(drawingRequest(text, { model: '6M-2104' }), undefined);
  assert.equal(drawingRequest(text, { brand: '久保田' }), undefined);
  assert.equal(drawingRequest(text, { machineType: '无人机' }), undefined);
});

test('附加的实车险情或未解除的风险始终优先于看图', async () => {
  for (const dialog of [
    ['看一下鸿鹄T70的电池剖面，已经在冒烟'],
    ['鸿鹄T70电池电缆的剖面图，手碰哪端不会触电'],
    ['鸿鹄T70，定位不准', '还在走', '给我看定位天线剖面图'],
    ['鸿鹄T70，定位不准', '我看不清', '有图吗'],
    ['鸿鹄T70有火花', '电池包的结构图'],
    ['鸿鹄T70，充不进电', '它冒烟了', '看看电池的剖面图'],
    ['给我看看约翰迪尔6M-2104的液压阀，能不能调压'],
  ]) {
    const { reply, route } = await ask(...dialog);
    assert.equal(route, 'safe', dialog.join(' / '));
    assert.equal(reply.illustration, undefined);
    assert.doesNotMatch(reply.sourceNote, /农机大厅/);
  }
});
