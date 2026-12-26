import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { tractorCards } from '../server/knowledge/card-archive';
import { createDiagnosticService } from '../server/diagnosis/service';
import type { DiagnosticRequest } from '../server/diagnosis/request';

const reply = createDiagnosticService({
  hasAnyConfigured: () => false,
  chat: async () => { throw new Error('调用了外部服务'); },
}, { cardArchive: tractorCards, config: { logDecisions: false } });

function local(mode: 'auto' | 'knowledge_only' = 'auto') {
  const history: DiagnosticRequest['history'] = [];
  return async (content: string) => {
    history.push({ role: 'user', content });
    const result = await reply({ history, diagnosisMode: mode, machineType: '拖拉机' });
    assert.equal(result.diagnosisTrace?.aiAttempts, 0, content);
    const text = result.choices[0].message.content;
    history.push({ role: 'assistant', content: text });
    return { text, refs: result.knowledgeSources, route: result.coordination?.route };
  };
}

test('东方红 ME30/35 按发动机区分泵，追加问题只接受当次实际机型的答复', async () => {
  loadKnowledgeBase();
  for (const [engine, expected] of [['JD390', /CBN-E310，右旋、花键/], ['ZN390T', /CBN-E310B，左旋/]] as const) {
    const send = local();
    const one = await send('东方红 ME304 用的液压泵什么型号？');
    assert.match(one.text, /发动机铭牌/);
    assert.doesNotMatch(one.text, /CBN/);
    assert.equal(one.refs.length, 0);
    const result = await send(engine);
    assert.match(result.text, expected);
    assert.equal(result.refs.length, 1);
    assert.equal(result.refs[0].sourceId, 'SRC-YTO-ME30-35-RU');
    assert.match(result.refs[0].locator!, /物理第10页，未见印刷页码/);
  }
  const ask = local();
  await ask('东方红 ME300 液压泵型号');
  assert.match((await ask('JD390还是ZN390T不知道')).text, /先不要按整车型号买泵/);
  for (const question of [
    '小厂拼的四轮，参照东方红 ME304 液压泵型号行不行',
    '东方红ME304配JD390和ZN390T液压泵型号和旋向是什么',
    '东方红 ME324，配JD390，液压泵型号是多少',
    '东方红 ME354 柴油机型号为TY395 液压泵旋向',
    '东方红ME324 液压泵型号是多少，换过发动机',
    '东方红 ME304，配TY395，液压泵旋向',
  ]) {
    const result = await local()(question);
    assert.doesNotMatch(result.text, /CBN-|TK-/, question);
    assert.equal(result.refs.length, 0, question);
  }
});

test('后悬挂升起时抖动只引用本车的故障表，现场危险优先于查表', async () => {
  loadKnowledgeBase();
  for (const [question, match, page] of [
    ['东方红 ME304，抬到一半哆嗦，怎么回事？', /阀关闭不严.*油缸/, 48],
    ['NorTrac40XT 农具一抬就抖', /滤清器堵塞.*齿轮泵/, 54],
  ] as const) {
    const { text, refs } = await local()(question);
    assert.match(text, match);
    assert.match(text, /空着也抖/);
    assert.match(text, /不要拆管/);
    assert.doesNotMatch(text, /TK-|制动盘|未配置外部 AI/);
    assert.equal(refs.length, 1);
    assert.ok(refs[0].locator?.includes('物理第' + page + '页'));
  }
  const danger = await local()('东方红 ME304，提升时抖动，上面站着人，怎么办');
  assert.equal(danger.route, 'safe');
  assert.match(danger.text, /远离悬起/);
  const send = local();
  await send('东方红 ME304 液压泵型号');
  const injury = await send('手指被液压油射伤了，是否需要立刻就医');
  assert.match(injury.text, /注入伤.*急救/);
  assert.equal(injury.refs.length, 0);
});

test('NorTrac 连写和分写保留完整型号，前驱动桥与螺栓条件不可省略', async () => {
  loadKnowledgeBase();
  for (const mode of ['auto', 'knowledge_only'] as const) {
    const hit = await local(mode)('NorTrac 40XT，四驱传动系统油量是多少？');
    assert.match(hit.text, /四驱机型.*27 L/);
    assert.equal(hit.refs[0].sourceId, 'SRC-NORTRAC-YFXT40-50OMAN-EN');
    assert.match(hit.refs[0].locator!, /物理第91、86页，印刷第85、80页/);
    for (const q of [
      'NorTrac40XT，前驱动桥油量是多少？我的车是两驱',
      'NorTrac 40XT，装的是M14，发动机与变速箱连接螺栓扭矩是多少？',
      'NorTrac 40XT-A 变速箱输出轴后端轴承型号',
      'NorTrac 40XT 改装后 发动机与变速箱连接螺栓表列力矩是多少',
      'NorTrac40XT 改装后提升器液压油规格',
    ]) {
      const miss = await local(mode)(q);
      assert.doesNotMatch(miss.text, /7 L|77\.7|6211N|J20A/, q);
      assert.ok(!miss.refs.some(r => r.sourceId === 'SRC-NORTRAC-YFXT40-50OMAN-EN'));
    }
  }
});

test('按条目和原始双机型标题回查液压泵时，每台车及发动机都须匹配', () => {
  loadKnowledgeBase();
  for (const model of ['ME300', 'ME304']) {
    const context = { machineType: '拖拉机', brand: '东方红', model };
    for (const [engine, suffix, other] of [['ZN390T', '004', 'JD390'], ['JD390', '005', 'ZN390T']]) {
      const id = 'KB-YTO-ME30-35-RU-FIELD-P010-' + suffix;
      const query = '查阅 ' + id;
      const heading = engine + ' 液压泵型号和旋向（ME300、ME304）';
      for (const detail of [heading, '实装发动机型号 ' + engine]) {
        const hit = retrieve(query + '，' + detail, 1, context)[0];
        assert.equal(hit?.entryId, id, detail);
        assert.equal(hit?.sourceId, 'SRC-YTO-ME30-35-RU');
        assert.equal(hit?.engineModel, engine);
      }
      const lookup = query + '，' + heading;
      assert.equal(retrieve(lookup, 1, { ...context, model: 'ME300/ME304' })[0]?.entryId, id);
      assert.deepEqual(retrieve(lookup, 1, { ...context, model: 'ME324' }), []);
      assert.deepEqual(retrieve(lookup, 1, { ...context, engineModel: other }), []);
      for (const detail of ['', other, heading + '，另有 ' + other, heading + '，ME324', '拼装机，' + heading,
        heading.replace('ME304', 'ME324'), heading.replace('ME300', 'ME320'), heading.replace('旋向', '安装')]) {
        assert.deepEqual(retrieve(query + '，' + detail, 1, context), [], query + detail);
      }
    }
  }
});
