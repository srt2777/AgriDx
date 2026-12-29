import assert from 'node:assert/strict';
import test from 'node:test';
import { exhibitReferences } from '../src/features/chat/exhibit-references';
import { findInThread, threadReport } from '../src/features/chat/thread-tools';
import { HALL_EXAMPLE_DEVICES } from '../src/features/campus-equipment/hall-example-data';
import { assemblyLabel, chinese, exhibitQuestion, exhibitDimensions, hallAssets, type DeviceId } from '../shared/equipment-reference';
import { createDiagnosticService } from '../server/diagnosis/service';
import { exhibitInquiry } from '../server/diagnosis/exhibit-inquiry';

test('each assembly and dimension opens its own bilingual gallery reference, never a diagnostic entry', () => {
  for (const id of Object.keys(hallAssets) as DeviceId[]) {
    assert.equal(chinese[id], HALL_EXAMPLE_DEVICES.find(d => d.id === id)?.name);
    for (const zh of [true, false]) {
      const whole = exhibitInquiry(exhibitQuestion(id, zh));
      for (const part of hallAssets[id].assemblies) {
        const text = exhibitQuestion(id, zh, part);
        const result = exhibitInquiry(text);
        const label = assemblyLabel(part, zh, id)[0];
        assert.ok(whole?.understanding.includes(label), label);
        assert.ok(result?.understanding.includes(label), text);
        assert.deepEqual(result.causes, []);
        assert.equal(result.supportLevel, 'none');
        for (const extra of ['有人受伤', '能换吗', '怎么拆', '轮胎气压多少']) assert.equal(exhibitInquiry(text + extra), undefined);
      }
      for (const dimension of exhibitDimensions[id]?.measurements ?? []) {
        const result = exhibitInquiry(exhibitQuestion(id, zh, null, dimension));
        assert.ok(result?.understanding.includes(String(dimension.mm)));
        assert.equal(result.supportLevel, 'reference_only');
        if (id === 'a3') assert.match(result.understanding, /^P2404-7V.*P7000.*5,710.*5,620/);
        if (id === 'b2') assert.match(result.understanding, /^M2004-5RP.*2,730.*M2004-6W/);
        assert.ok(result.sourceNote.length > 10);
        const references = exhibitReferences(result);
        assert.ok(references?.links.length, id);
        assert.ok(references.links.every(link => /^https?:/.test(link.href)));
        const messages = [{ role: 'assistant' as const, id: 'test', content: result.understanding, diagnosticReply: result }];
        const exported = threadReport(messages, (cn, en) => zh ? cn : en);
        assert.ok(exported.includes(result.sourceNote) && exported.includes(references.links[0].href));
        if (id === 'a2') {
          assert.match(references.note, /10-1.*80-10.*35.*155/);
          assert.deepEqual(findInThread(messages, 'OMAL249104'), [0]);
          assert.equal(references.links[0].page, 310);
        }
        assert.equal(exhibitReferences({ ...result, sourceNote: 'https://untrusted.invalid/a' }), undefined);
        if (id === 'a2') assert.match(result.sourceNote, /OMAL249104.*500A-1.*310/);
      }
    }
  }
});

test('old hall drafts keep the same part, edited repair questions return to normal routing', () => {
  assert.match(exhibitInquiry('沃得 2BF-24的开沟器，有哪些需要核对的资料？')!.topic, /2BF-24 谷物条播机/);
  assert.equal(exhibitInquiry('沃得 2BF-24的开沟器使用时经常堵，怎么维修？'), undefined);
  assert.match(exhibitInquiry(exhibitQuestion('c2', true, 'threshing'))!.understanding, /隔离动力/);
  const old = exhibitInquiry('约翰迪尔 6M-2104的发动机罩，有哪些需要核对的资料？');
  assert.match(exhibitInquiry('约翰迪尔 6M-2104 的前悬挂，有哪些需要核对的资料？')!.understanding, /选装/);
  assert.match(old!.understanding, /格栅.*\n.*铭牌/);
  assert.match(exhibitInquiry(exhibitQuestion('a2', true, 'frontHitch'))!.understanding, /选装.*\n.*不要进入/);
  assert.equal(exhibitInquiry('我在农机大厅的收割机下面，割台掉下来了。'), undefined);
  assert.equal(exhibitInquiry('东方红 LX2204的前悬挂，有哪些需要核对的资料？'), undefined);
});

test('opening each exact gallery prompt uses its selected part and never retrieves unrelated repairs', async () => {
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false },
    retrieve: text => assert.fail('fault retrieval for ' + text),
    prepareRetrieval: async text => assert.fail('fault shards for ' + text),
  });
  for (const id of Object.keys(hallAssets) as DeviceId[]) {
    for (const zh of [true, false]) {
      const questions = [exhibitQuestion(id, zh),
        ...hallAssets[id].assemblies.map(part => exhibitQuestion(id, zh, part)),
        ...exhibitDimensions[id]?.measurements.map(m => exhibitQuestion(id, zh, null, m)) ?? []];
      for (const content of questions) {
        const result = await run({ history: [{ role: 'user', content }], diagnosisMode: 'knowledge_only' });
        assert.equal(result.diagnosticReply?.understanding, exhibitInquiry(content)?.understanding, content);
        assert.deepEqual(result.knowledgeSources, [], content);
      }
    }
  }
});
