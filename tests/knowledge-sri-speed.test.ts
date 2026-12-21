import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sriSpeedIndexKeys, sriSpeedSubjects } from '../server/knowledge/sri-speed';
import { matchesManualLookupTerm } from '../server/knowledge/evidence';
import { sriInquiry } from '../server/diagnosis/sri-inquiry';
import type { DiagnosticHistoryMessage } from '../server/knowledge/conversation';

const first = '欧洲版随车手册 OMAL226005 A0。PowrQuad PLUS 30 km/h 版 16/16，SRI 700 mm，常规挡 A1 挡，理论车速是多少？';
const key = (q: string) => [...sriSpeedSubjects(q)].join('＋');
const model = { brand: '约翰迪尔', model: '6110M', machineType: '拖拉机' };
function follow(...turns: string[]) {
  const history: DiagnosticHistoryMessage[] = [];
  for (const text of turns) {
    history.push({ role: 'user', content: text });
    const result = sriInquiry(history, model);
    if (history.length === turns.length * 2 - 1) return result;
    assert.ok(result?.reply);
    assert.equal(result.reply.questions.length, 1);
    history.push({ role: 'assistant', content: result.reply.understanding + result.reply.questions[0].text });
  }
}

test('SRI cell preserves transmission, design speed, factory configuration, gear direction and column', () => {
  const expected = '表速配置pq3016xs＋表速胎径700＋表速挡位a1';
  assert.equal(key(first), expected);
  assert.equal(key(first + first), expected);
  assert.equal(key(first.replace('A1 挡', 'B范围R2档').replace('常规', '爬行')), '表速配置pq3016xc＋表速胎径700＋表速挡位br2');
  const dual = first.replace('30 km/h 版 16/16', '40 km/h 版 24/24，出厂配爬行变速箱');
  const terms = [['表速配置pq4024ws', '表速配置aq4024ws'], ['表速胎径700'], ['表速挡位a1']];
  assert.deepEqual(sriSpeedIndexKeys(terms), [key(dual), key(dual.replace('PowrQuad', 'AutoQuad'))]);
  assert.notEqual(key(dual.replace('出厂配', '出厂未配')), key(dual));
  assert.ok(terms.every(g => g.some(v => matchesManualLookupTerm(dual, '', v))));
  assert.equal(key(dual.replace('PowrQuad PLUS', 'AutoQuad PLUS EcoShift')), '表速配置ae4024ws＋表速胎径700＋表速挡位a1');
  assert.equal(key(first.replace('PowrQuad PLUS 30 km/h 版 16/16', 'DirectDrive 50 km/h 版 24/24')
    .replace('A1 挡', 'CR8 挡')), '表速配置dd5024xs＋表速胎径700＋表速挡位cr8');
});

test('a missing field, competing values, a symptom or a suggested action cannot select a cell', () => {
  for (const phrase of ['SRI 700 mm', '版 16/16', '常规挡', 'A1 挡', '30 km/h', 'PowrQuad PLUS']) {
    assert.equal(key(first.replace(phrase, '')), '');
  }
  for (const suffix of ['还是 A2 挡', '倒车', 'SRI 775 mm', '40 km/h', '爬行挡', '没确认', '跑得特别慢', '油压灯在闪',
    '用这个挡下坡可以吗', '2100 rpm', '量下来 3.2 km/h', '换成 DirectDrive']) assert.equal(key(first + suffix), '', suffix);
  assert.equal(key(first.replace('16/16', '16/20')), '');
  assert.equal(key(first.replace('常规挡', '出厂未配爬行变速箱，爬行挡')), '');
  assert.equal(key(first.replace('A1 挡', '前进 AR1 挡')), '');
  assert.equal(sriSpeedIndexKeys([['表速配置pq3016xs'], ['表速胎径700']]), undefined);
});

test('a spoken ordinal is not an A range, and a single reply can supply several fields', () => {
  const start = '我这车一档能跑多快啊';
  assert.match(follow(start)?.reply?.questions[0]?.text ?? '', /字母/);
  assert.equal(follow(start, '就是A区那个一档', '补充：常规挡', 'PowrQuad PLUS，30公里版，16/16',
    'OMAL226005 ISSUE A0', '700')?.question?.includes('SRI 700 mm'), true);
  assert.equal(key(follow(start, 'A1，常规挡，PowrQuad PLUS', '30公里版，16/16', 'OMAL226005 A0', '700')!.question!), key(first));
  assert.equal(follow(start, 'BR2'), undefined);
  assert.equal(follow(start, '不知道')?.reply?.questions.length, 0);
  assert.equal(follow(start, 'A1，制动失灵'), undefined);
  assert.equal(follow(start, '换一台车'), undefined);
  assert.equal(follow(start, 'A1，常规挡，PowrQuad PLUS', '30公里版，16/16', 'OMAL226005 A0', '7 00'), undefined);
  assert.equal(follow('一挡挂不进去了'), undefined);
  assert.equal(follow('一挡能跑多快，现在还亮着红灯'), undefined);
  assert.equal(follow(first.replace('OMAL226005', 'OMAL225936')), undefined);
});

test('an unprovided book and factory option stay unfilled, including in a short reply', () => {
  const partial = first.split('。')[1];
  assert.match(follow(partial)?.reply?.questions[0].text ?? '', /封面/);
  assert.equal(key(follow(partial, 'OMAL226005 A0')!.question!), key(first));
  const turns = ['A1挡一般能跑多快', '常规挡，AutoQuad PLUS，40公里，24/24', 'OMAL226005 A0'];
  assert.match(follow(...turns)?.reply?.questions[0].text ?? '', /出厂/);
  assert.equal(key(follow(...turns, '出厂未配爬行变速箱', '725')!.question!), '表速配置aq4024ns＋表速胎径725＋表速挡位a1');
  assert.equal(follow(...turns, '可能有，还是没有'), undefined);
});

test('PowrReverser and the MC/RC ranges do not fall through to neighbouring products', () => {
  const question = first.replace('OMAL226005', 'OMAL226029').replace('PowrQuad PLUS', 'PowrReverser');
  assert.equal(key(question), '表速配置pr3016xs＋表速胎径700＋表速挡位a1');
  assert.equal(key(question.replace('PowrReverser', 'PowrReverser PLUS')), '');
  assert.equal(key(question + ' 还是 PowrQuad PLUS'), '');
  assert.equal(key('6095RC ' + first), key(first));
  assert.equal(key('6095RCX ' + first), '');
  const f = follow('A1挡一般能跑多快', '常规挡，AutoQuad PLUS，40公里，24/24', 'OMAL226029 A0');
  assert.match(f?.reply?.questions[0].text ?? '', /出厂/);
});
