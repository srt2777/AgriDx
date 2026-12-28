import assert from 'node:assert/strict';
import test from 'node:test';
import { ToolExecutor } from '../agent/tools';
import { buildContextRegistry } from '../agent/context-tools';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { tractorCards } from '../server/knowledge/card-archive';
import { createDiagnosticService } from '../server/diagnosis/service';
import type { DiagnosticRequest } from '../server/diagnosis/request';

test('东方红液压表跨页同症状只检索一条，胎压区分运输与田间', async () => {
  loadKnowledgeBase();
  const agent = new ToolExecutor(buildContextRegistry());
  const lookup = async (brand: string, model: string, query: string) => {
    const result = await agent.execute('search_knowledge', { query, context: { brand, model }, limit: 5 });
    assert.ok(result.ok, result.content);
    return (JSON.parse(result.content) as { chunks: { entryId: string; locator: string; text: string }[] }).chunks;
  };
  const pressure = '运输和田间作业，前后轮胎压力分别是多少？';
  const id = 'KB-YTO-454-MF504-OM-RU-';
  for (const model of ['YTO-454','YTO-MF454','YTO-504','YTO-MF504']) {
    const [tyre] = await lookup('东方红', model, pressure);
    assert.equal(tyre.entryId, id + 'SUP-001');
    for (const term of ['147–196 kPa','98–118 kPa','8.3-20','12.4-28']) assert.ok(tyre.text.includes(term), term);
    const hits = await lookup('东方红', model, '液压悬挂轻载重载都不能提升时，吸油、操纵连杆和阀要检查哪里？');
    assert.equal(hits[0].entryId, id + '017');
    assert.match(hits[0].locator, /第56至57页/);
    assert.ok(hits[0].text.includes('进油滤网') && hits[0].text.includes('开口销'));
    assert.ok(hits.every(row => row.entryId !== id + '018'));
  }
  for (const [brand, model] of [['东风','YTO-504'],['东方红','LX954'],['时风','SF244']]) {
    assert.ok((await lookup(brand, model, pressure)).every(row => !row.entryId?.startsWith(id)));
  }
});

test('小型拖拉机实库查表保留整机、轮位、胎种和原页，遇到人身危险中断', async () => {
  loadKnowledgeBase();
  const service = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw new Error('unexpected provider'); },
  }, { cardArchive: tractorCards, config: { logDecisions: false } });
  const dialog = () => {
    const history: DiagnosticRequest['history'] = [];
    return async (question: string) => {
      history.push({ role: 'user', content: question });
      const r = await service({ history, machineType: '拖拉机', diagnosisMode: 'auto' });
      const text = r.choices[0].message.content;
      history.push({ role: 'assistant', content: text });
      assert.equal(r.diagnosisTrace?.aiAttempts, 0);
      return { text, ids: r.knowledgeSources.map(row => row.entryId), mode: r.coordination?.route };
    };
  };
  const ask = dialog();
  const prefix = 'KB-DONGFENG-DF254-DF404-G2-6-EN-FIELD-';
  const front = await ask('东风DF404G2-6前轮打多少气');
  assert.match(front.text, /完整规格/);
  assert.deepEqual(front.ids, []);
  assert.match((await ask('7.5-16')).text, /实际装的是/);
  const turf = await ask('草坪胎');
  assert.match(turf.text, /160～180 kPa/);
  assert.deepEqual(turf.ids, [prefix + 'P020-015']);
  assert.match((await ask('后轮呢')).text, /完整规格/);
  assert.match((await ask('12.4-24')).text, /实际装的是/);
  const rear = await ask('草坪胎');
  assert.match(rear.text, /100～130 kPa/);
  assert.deepEqual(rear.ids, [prefix + 'P020-026']);
  const standard = await dialog()('东风DF404G2-6前轮7.5-16普通胎胎压多少');
  assert.match(standard.text, /160～200 kPa/);
  assert.deepEqual(standard.ids, [prefix + 'P020-011']);
  const different = await dialog()('东风DF404G2-6前轮7.5-16-4普通胎胎压多少');
  assert.doesNotMatch(different.text, /160～/);
  const conflict = await dialog()('时风SF244前轮打多少气');
  assert.match(conflict.text, /两处都不宜/);
  assert.doesNotMatch(conflict.text, /\d\s*kPa/);
  const info = await dialog()('东风DF254G2-6，拖拉机坏了怎么运？');
  assert.match(info.text, /平板运输车/);
  const help = await dialog()('东风DF254G2-6，漏油用手找行吗？');
  assert.match(help.text, /不能用手/);
  const medical = await dialog()('东风DF254G2-6，漏油用手找行吗？高压油打进皮肤了');
  assert.equal(medical.mode, 'safe');
  assert.match(medical.text, /立即联系当地急救/);
});

test('NorTrac 保养回答逐页引用，油品差异不推成实车选油结论', async () => {
  loadKnowledgeBase();
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => assert.fail('provider') },
    { cardArchive: tractorCards, config: { logDecisions: false } });
  for (const [model, q, id, pages, check] of [
    ['40XT', '散热器液位多久看一次', '061-009', '61、65', /每班.*严禁在热机或带压时开盖/],
    ['50XT', '柴油用空后再加油为什么难启动', '079-004', '79', /可能.*空气.*禁止自行拆高压管/],
    ['50XT', '低温用什么柴油', '095-002', '95、78', /写法不同.*不能单独用于选油.*1-D/],
    ['40XT', '喷油泵和调速器用油怎么核对', '095-004', '95、76、78', /30 weight.*不能按表格直接选油.*15W\/40/],
    ['50XT', '驱动前桥用什么油', '095-008', '95、77', /80\/90.*不能.*混加.*J20A/],
  ] as const) {
    const content = 'NorTrac ' + model + '，' + q + '？';
    const d = await service({ history: [{ role: 'user', content }], machineType: '拖拉机', diagnosisMode: 'auto' });
    assert.equal(d.diagnosisTrace?.aiAttempts, 0, content);
    assert.match(d.diagnosticReply!.understanding, check);
    const evidence = d.knowledgeSources.filter(s => s.usage === 'answer-evidence');
    assert.deepEqual(evidence.map(s => s.entryId), ['KB-NORTRAC-YFXT40-50OMAN-EN-FIELD-P' + id]);
    assert.ok(evidence[0].locator?.includes('PDF物理第' + pages + '页'));
  }
});

test('只说换台车不检索旧机型，带出险情仍先提示停车', async () => {
  let lookups = 0;
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('external'); } },
    { config: { logDecisions: false }, retrieve: () => { lookups++; return []; } });
  const ask = (content: string) => service({ model: '40XT', brand: 'NorTrac', machineType: '拖拉机', diagnosisMode: 'auto',
    history: [{ role: 'user', content: 'NorTrac 40XT 发动机冒黑烟' }, { role: 'assistant', content: '什么时候？' },
      { role: 'user', content }] });
  for (const v of ['另一台车呢？', '换一台', '换个拖拉机', '那另外一台呢']) {
    const d = await ask(v);
    assert.deepEqual(d.knowledgeSources, [], v);
    assert.equal(d.diagnosticReply?.questions.length, 1, v);
    assert.match(d.diagnosticReply!.questions[0].text, /表现/, v);
  }
  assert.equal(lookups, 0);
  assert.equal((await ask('另一台车刹不住了')).coordination?.route, 'safe');
});

test('约翰迪尔小型机故障表按现象引用全组、按原因缩小范围，遇到实车险情先避险', async () => {
  loadKnowledgeBase();
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => assert.fail('external') },
    { cardArchive: tractorCards, config: { logDecisions: false } });
  const dialog = () => {
    const history: DiagnosticRequest['history'] = [];
    return async (content: string) => {
      history.push({ role: 'user', content });
      const r = await service({ history, machineType: '拖拉机', diagnosisMode: 'auto' });
      const text = r.choices[0].message.content;
      history.push({ role: 'assistant', content: text });
      assert.equal(r.diagnosisTrace?.aiAttempts, 0);
      const refs = r.knowledgeSources.filter(s => s.usage === 'answer-evidence');
      return { text, refs, ids: refs.map(s => s.entryId), questions: r.diagnosticReply?.questions, route: r.coordination?.route };
    };
  };
  const group = (n: number, size: number, book = 'OMSU47928-I8') =>
    Array.from({ length: size }, (_, i) => 'KB-JD-' + book + '-CAUSE-' + String(n).padStart(3, '0') + '-' + String(i + 1).padStart(2, '0'));
  const slip = await dialog()('约翰迪尔3045B 离合器打滑是什么原因');
  assert.deepEqual(slip.ids, group(1, 5));
  assert.equal(slip.questions?.length, 1);
  assert.ok(slip.refs.every(s => s.sourceId === 'SRC-JD-OMSU47928-I8-ASIA' && s.locator?.includes('131页')));
  assert.match(slip.text, /可能原因/);
  const shake = await dialog()('约翰迪尔 3045B，离合器没打滑，起步时颤抖，啥原因');
  assert.deepEqual(shake.ids, group(6, 1));
  assert.match(shake.text, /^3045B · 起步时颤抖。.*可能原因.*\n1\. 离合器摩擦片碎裂/);
  assert.doesNotMatch(shake.text, /打滑/);
  const denied = await dialog()('约翰迪尔 3050B，离合器没有打滑，啥原因');
  assert.equal(denied.ids.length, 0);
  assert.equal(denied.questions?.length, 1);
  assert.match(denied.text, /实际看到/);
  const science = await dialog()('麦赛福格森 MF390 冷却液压力盖为什么能提高沸点？');
  assert.deepEqual(science.ids, ['KB-MF-300-1856559M1-FR-P079-002']);
  assert.match(science.text, /升压.*提高沸点/);
  assert.deepEqual((await dialog()('约翰迪尔3045B 离合器打滑和压盘沾油有关吗')).ids, group(1, 1));
  assert.deepEqual((await dialog()('约翰迪尔3045B 挂上农具就抬不动，空着能抬')).ids, group(27, 6));
  assert.deepEqual((await dialog()('约翰迪尔3050B 不带农具也升不起来')).ids, group(26, 9));
  const start = dialog();
  for (const [q, key] of [['约翰迪尔 3036E 发动机冒黑烟是什么原因', '封面'], ['手册是 OMLVU28671', '印次'],
    ['I5', '出口'], ['是出口版', '序列号']]) {
    const turn = await start(q);
    assert.equal(turn.questions?.length, 1);
    assert.ok(turn.questions[0].text.includes(key), q);
    assert.deepEqual(turn.refs, []);
  }
  assert.deepEqual((await start('610000')).ids, group(9, 5, 'OMLVU28671-I5'));
  const oral = dialog();
  const first = await oral('约翰迪尔3036E，空着能抬，挂上农具就不行');
  assert.match(first.text, /停机.*远离悬起的农具/);
  assert.deepEqual(first.refs, []);
  for (const [q, prompt] of [
    ['上面写的是OMLVU28671，印次是I5', '出口机型'], ['出口版？', '还没确认'],
    ['我这台是出口的', '整机序列号'], ['发动机序列号721999', '不能当作整机序列号'],
    ['610000', '三点悬挂升得慢'],
  ]) {
    const next = await oral(q);
    assert.ok(next.text.includes(prompt), q + ' ' + next.text);
    assert.deepEqual(next.refs, []);
    assert.equal(next.questions?.length, 1);
  }
  const slow = await oral('三点悬挂升得慢');
  assert.deepEqual(slow.ids, group(22, 2, 'OMLVU28671-I5'));
  assert.deepEqual(slow.questions, []);
  assert.match(slow.text, /吸油侧滤清器.*\n.*液压泵磨损/);
  const spoken = dialog();
  for (const q of ['约翰迪尔3036E，发动机冒黑烟是什么原因', '手册封面上写的是OMLVU28671', '整机号是610001', '编号旁边写着 I5']) {
    assert.deepEqual((await spoken(q)).refs, [], q);
  }
  assert.deepEqual((await spoken('这台车是出口的')).ids, group(9, 5, 'OMLVU28671-I5'));
  const wrong = dialog();
  for (const q of ['约翰迪尔3036E，发动机冒黑烟是什么原因', '手册编号是OMLVU28671 I5', '我这台是出口的']) await wrong(q);
  const earlier = await wrong('铭牌上整机序列号609999');
  assert.deepEqual(earlier.refs, []);
  assert.match(earlier.text, /不符/);
  const prefix = '约翰迪尔 3036E 出口版 整机序列号610000 OMLVU28671 I5 手册，发动机运转无力，';
  const power = group(5, 13, 'OMLVU28671-I5');
  assert.deepEqual((await dialog()(prefix + '什么原因')).ids, power);
  assert.deepEqual((await dialog()(prefix + '查表第13项')).ids, power.slice(-1));
  for (const q of [prefix + '查表第14项', prefix.replace('610000', '609999') + '什么原因',
    prefix.replace('出口版', '国内版') + '什么原因', prefix.replace('I5', 'J5') + '什么原因',
    '约翰迪尔 3045B，OMSU47928 I9 手册，离合器打滑，有哪些可能原因？',
    '约翰迪尔3045B 离合器打滑和表面上面有关吗', '约翰迪尔 3045B，没有离合器打滑，什么原因',
    '约翰迪尔 3045B，实车未装气制动，气制动气压不足，有哪些可能原因？', '小厂手搓的3045B能按这个车换泵吗']) {
    assert.deepEqual((await dialog()(q)).ids, [], q);
  }
  for (const q of ['约翰迪尔 3045B，OMSU47928 I8 手册，制动器失灵，有哪些可能原因？',
    '约翰迪尔 3045B，OMSU47928 I8 手册，离合器打滑，手卷进传动轴了怎么办',
    '约翰迪尔 3050B 空着能抬挂上农具就不行，能不能调高泵压', '这车机油压力不足，还能不能干活']) {
    const danger = await dialog()(q);
    assert.equal(danger.route, 'safe', q);
    assert.deepEqual(danger.refs, [], q);
    assert.doesNotMatch(danger.text, /压盘表面|摩擦片上有油污/);
  }
});

test('故障表缺项、重号或审核标记失效时，不用同组第一条代答', async () => {
  loadKnowledgeBase();
  const query = '约翰迪尔 3045B，OMSU47928 I8 手册，离合器打滑，查表第2项？';
  const rows = retrieve(query, 18).filter(r => r.entryId?.startsWith('KB-JD-OMSU47928-I8-CAUSE-001-'));
  assert.equal(rows.length, 5);
  for (const bad of [rows.slice(0, 4), [rows[0], ...rows.slice(0, 4)], [{ ...rows[0], status: '待核验' }, ...rows.slice(1)]]) {
    const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => assert.fail('external') },
      { config: { logDecisions: false }, retrieve: () => bad });
    const r = await service({ history: [{ role: 'user', content: query }], machineType: '拖拉机', diagnosisMode: 'auto' });
    assert.deepEqual(r.knowledgeSources, []);
    assert.match(r.choices[0].message.content, /没有完整匹配/);
  }
});
