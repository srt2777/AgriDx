import assert from 'node:assert/strict';
import test from 'node:test';
import { loadKnowledgeBase } from '../server/knowledge/retriever';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { createDiagnosticService } from '../server/diagnosis/service';

test('LN2104 配套规格和件号可按原表查阅，故障处置和错版请求不输出这些参数', async () => {
  loadKnowledgeBase();
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local test'); } });
  async function lookup(query: string, model = 'LN2104') {
    const result = await diagnose(parseDiagnosticRequest({
      diagnosisMode: 'knowledge_only', machineType: '拖拉机', brand: '东方红', model,
      messages: [{ role: 'user', content: '东方红 ' + model + ' ' + query }],
    }));
    return result.diagnosticReply!;
  }
  const lookups = [
    ['旋耕机万向传动轴耕作和提升位置的夹角上限各是多少？', '10°', '30°', '250 mm'],
    ['液压输出阀每片要配几个快换接头，螺纹是什么规格？手册怎么说？', '两个', 'ZG1/2'],
    ['液压油滤报警后怎样区分吸油和回油滤芯件号？', 'YLXA-178-80', 'YLXA-179-20'],
  ];
  for (const [query, ...terms] of lookups) {
    const reply = await lookup(query);
    for (const term of terms) assert.ok(reply.understanding.includes(term), query + reply.understanding);
    assert.match(reply.sourceNote, /PDF物理第/);
    const wrong = await lookup(query, 'LF2104');
    for (const term of terms) assert.ok(!wrong.understanding.includes(term));
  }
  for (const [query, value] of [
    ['传动轴现在卡死了，怎么拆？旋耕机万向传动轴夹角上限多少？', '30°'],
    ['液压输出阀漏油，能带压拆快换接头吗？螺纹是什么规格？', 'ZG1/2'],
    ['液压油滤报警后能不停机换吸油滤芯吗？件号是什么？', 'YLXA-178-80'],
  ]) {
    const reply = await lookup(query);
    assert.ok(!reply.understanding.includes(value), query);
    assert.match(reply.understanding, /安全|危险/);
  }
});
