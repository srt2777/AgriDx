import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { createDiagnosticService } from '../server/diagnosis/service';
import { loadKnowledgeBase } from '../server/knowledge/retriever';

test('MF300 lift control lookups cite the original page and respect Intermix model coverage', async () => {
  loadKnowledgeBase();
  const service = createDiagnosticService({
    hasAnyConfigured: () => false,
    chat: async () => { throw new Error('Expected local manual lookup'); },
  }, { config: { logDecisions: false } });
  const answer = async (model: string, question: string) => {
    const { diagnosticReply } = await service(parseDiagnosticRequest({
      brand: '麦赛福格森',
      machineType: '拖拉机',
      model,
      diagnosisMode: 'knowledge_only',
      messages: [{ role: 'user', content: `请查维修手册 1856 559 M1。${question}` }],
    }));
    return diagnosticReply;
  };

  const limitQuestion = 'Intermix 怎么限制最大入土深度？';
  const limit = await answer('MF399', limitQuestion);
  assert.match(limit.understanding, /上升位.*最大深度/s);
  assert.match(limit.sourceNote ?? '', /PDF物理第356页.*P356-007/s);
  const differentModel = await answer('MF390', limitQuestion);
  assert.doesNotMatch(differentModel.sourceNote ?? '', /P356-007/);

  const linkage = await answer('MF399', '连续泵送选择阀的右侧盖连杆怎么动作？');
  assert.match(linkage.understanding, /右侧盖.*吸油位/s);
  assert.match(linkage.sourceNote ?? '', /PDF物理第358页.*P358-007/s);
});
