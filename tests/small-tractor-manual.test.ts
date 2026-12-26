import test from 'node:test';
import assert from 'node:assert/strict';
import { smallTyreInquiry } from '../server/diagnosis/small-tyres';
import { tyreFields } from '../server/knowledge/small-tyre';
import { manualTopicMatches as matches } from '../server/knowledge/manual-topic';
import { resolveScope } from '../server/knowledge/scope';
import { tyreFailure } from '../server/knowledge/tyre-lookup';

const df = { brand: '东风', model: 'DF404G2-6' };
const user = (content: string) => ({ role: 'user', content });
const assistant = (content: string) => ({ role: 'assistant', content });
const topic = '前轮、前胎＋草坪胎、草地胎、草坪轮胎＋7.5-16＋胎压、气压、充气压力、打多少气';

test('同一轮位和胎号还有不同胎种，题干不能补齐未知字段', () => {
  const question = '东风 DF404G2-6 前轮 7.5-16 草地胎打多少气？';
  assert.ok(matches(question, topic));
  assert.ok(matches('前胎 ７.５—１６ 草坪胎压多少', topic));
  for (const replacement of [
    '标配胎', '不是草坪胎', '可能是草坪胎', '草坪胎和标配胎', '草坪胎后胎', '草坪胎换过', '', '草坪胎，已经漏气了',
  ]) assert.ok(!matches(question.replace('草地胎', replacement), topic), replacement);
  for (const replacement of ['7.5-16-4', '7.5-16.5', '7.5-160', '7.5-16NHS', '7.5-16或7.5-17', '7.5-16/4', '7.50-16']) {
    assert.ok(!matches(question.replace('7.5-16', replacement), topic), replacement);
  }
  assert.equal(tyreFields('手搓车照着东风的参数改的，前轮7.5-16草地胎打多少气'), undefined);
  for (const scope of [{}, { ...df, model: 'DF404G2-6A' }, { ...df, brand: '时风' }, { ...df, faultCodes: ['E01'] }]) {
    assert.equal(smallTyreInquiry([user(question)], scope), undefined);
  }
  assert.equal(smallTyreInquiry([user(question.replace('404','354'))], df), undefined);
  assert.equal(smallTyreInquiry([user(question.replace('草地胎','工业胎'))], df)?.reply?.supportLevel, 'none');
});

test('查表先问缺失信息，换轮位后清空旧胎号、胎种', () => {
  const history = [user('东风DF404G2-6前轮打多少气？')];
  const ask = (test: RegExp, value: string) => {
    const request = smallTyreInquiry(history, df)?.reply;
    assert.ok(request);
    assert.equal(request.questions.length, 1);
    const text = request.questions[0].text;
    assert.match(text, test);
    history.push(assistant(request.understanding + text), user(value));
  };
  ask(/完整规格/, '7.5-16');
  ask(/草坪胎/, '草地胎');
  assert.ok(matches(smallTyreInquiry(history, df)?.question ?? '', topic));
  history.push(assistant('df404g26 · 表列气压见 KB-DONGFENG-DF254-DF404-G2-6-EN-FIELD-P020-001'), user('不是前轮，是后轮'));
  ask(/完整规格/, '12.4-24');
  ask(/草坪胎/, '普通胎');
  assert.match(smallTyreInquiry(history, df)?.query ?? '', /后轮12\.4-24标配胎/);
  history[history.length - 1] = user('根本不是普通胎');
  assert.equal(smallTyreInquiry(history, df), undefined);
  history[history.length - 1] = user('看不清');
  assert.match(smallTyreInquiry(history, df)?.reply?.understanding ?? '', /不要按相近/);
  history[history.length - 1] = user('普通胎，轮胎有鼓包');
  assert.equal(smallTyreInquiry(history, df), undefined);
});

test('胎壁破损、鼓包优先于查询，不能将症状的否定句当成报告', () => {
  for (const end of ['胎侧鼓了个包', '但是现在有个大鼓包', '还有脱层', '胎侧露出帘线']) {
    const question = '前轮7.5-16草坪胎打多少气，' + end;
    assert.ok(tyreFailure(question), end);
    assert.ok(!smallTyreInquiry([user(question)], df));
  }
  assert.ok(!tyreFailure('前轮7.5-16草坪胎打多少气，没有鼓包'));
});

test('时风只召回前胎资料差异，不把手册中的冲突上限套到后轮', () => {
  const sf = { brand: '时风', model: 'SF244' };
  const ask = (question: string) => smallTyreInquiry([user(question)], sf);
  assert.match(ask('时风SF244前轮打多少气')?.question ?? '', /手册列的胎压上限/);
  assert.equal(ask('时风SF244后轮打多少气')?.reply?.supportLevel, 'none');
  assert.equal(ask('SF244前轮有个包，打几个气'), undefined);
});

test('图号与标号均须完整，连号、改口、比较不选其中之一', () => {
  const part = '图3-18、图 3-18＋2号、标号2、序号2、编号2、12号、标号12、序号12、编号12';
  for (const q of ['图3-18标号2', '图 3-18 编号12是什么', '图3-18里第１２号是什么']) assert.ok(matches(q, part), q);
  for (const q of ['图3-1中2号', '图3-18中1号', '图3-18中120号', '图3-18标号2和3', '图3-18中2、3号',
    '图3-18序号2到12', '图3-18中2号或3号', '图3-18-1中2号', '图3-18不是2号', '图3-18、图3-19中2号']) {
    assert.ok(!matches(q, part), q);
  }
  const wire = '电气原理图、电路图、线路图、电气图＋7号、标号7';
  assert.ok(matches('线路图里第7号叫什么', wire));
  assert.ok(!matches('图7里第7号', wire));
});

test('轴承代号、油封和密封圈的全部后缀都保留', () => {
  for (const code of ['6307', '6307N', '65TNK20', 'NF205', 'K223020', '524806К']) {
    const term = code + '＋轴承';
    assert.ok(matches('东风DF404G2-6，轴承' + code + '在哪儿', term), code);
    assert.ok(!matches(code + '-2RS轴承', term));
    assert.ok(!matches(code + '或6307-2RS轴承', term));
    assert.ok(!matches(code + '与6207轴承互换', term));
  }
  for (const code of ['NF205', 'K223020']) {
    const only = resolveScope('时风 SF240 ' + code + '轴承用几只', {});
    assert.deepEqual(only.models, resolveScope('时风 SF240', {}).models);
    assert.ok(resolveScope('机型' + code + '拖拉机', {}).models.length);
  }
  assert.ok(!matches('6307N轴承', '6307＋轴承'));
  assert.ok(!matches('524806K轴承', '524806К＋轴承'));
  assert.ok(matches('15 x 2.65 O型圈', '15×2.65＋O型圈'));
  assert.ok(!matches('115×2.65 O型圈', '15×2.65＋O型圈'));
  assert.ok(matches('油封SD 35×56×12', 'SD35×56×12、SD 35×56×12＋油封'));
  assert.ok(!matches('油封SD 35×56×12-B', 'SD35×56×12、SD 35×56×12＋油封'));
});

test('后桥螺栓附录必须对应唯一的直径、等级和连接位置', () => {
  const torque = '半轴壳与后桥壳、半轴壳和后桥壳＋M12＋8.8＋附录、手册、表列＋扭矩、力矩';
  const q = '半轴壳和后桥壳 M12 8.8级手册扭矩';
  assert.ok(matches(q, torque));
  for (const extra of ['还有M10', '另有10.9级', '螺距1.5', '换成粗牙', '涂油', 'M12×1.75', '并非M12']) {
    assert.ok(!matches(q + extra, torque), extra);
  }
  assert.ok(!matches(q.replace('M12', 'M120'), torque));
  assert.ok(!matches(q.replace('8.8', '8.80'), torque));
});

test('发动机型号可作为已有条件，不能覆盖用户追问的磨合项目', () => {
  const topic = '发动机型号、配什么发动机、柴油机型号、什么发动机';
  for (const q of ['时风SF240，发动机型号为SF138-2，发动机空载磨合几分钟？', '柴油机型号：390，空载磨合几分钟', '发动机型号 SF138-2 哪里看机油']) {
    assert.ok(!matches(q, topic), q);
  }
  for (const q of ['柴油机型号是什么', '时风SF244发动机型号', '东风DF304G2-6配什么发动机']) {
    assert.ok(matches(q, topic), q);
  }
});
