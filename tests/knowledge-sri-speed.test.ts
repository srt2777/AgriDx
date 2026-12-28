import { indexedTableEngines, sriModelEngines } from '../server/knowledge/sri-engines';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sriConflictingRow, sriSpeedReading, sriSpeedIndexKeys, sriSpeedReference, sriSpeedSubjects } from '../server/knowledge/sri-speed';
import { matchesManualLookupTerm } from '../server/knowledge/evidence';
import { validManualIssue } from '../server/knowledge/manual-issue';
import { archiveModelKey } from '../server/knowledge/scope';
import { sriMissReason } from '../server/knowledge/sri-availability';
import { sriInquiry, unlistedSriLookup } from '../server/diagnosis/sri-inquiry';
import { resolveDiagnosticContext, type DiagnosticHistoryMessage } from '../server/knowledge/conversation';

const first = '欧洲版随车手册 OMAL226005 A0。PowrQuad PLUS 30 km/h 版 16/16，SRI 700 mm，常规挡 A1 挡，理论车速是多少？';
const key = (q: string) => [...sriSpeedSubjects(q)].join('＋');
const model = { brand: '约翰迪尔', model: '6110M', machineType: '拖拉机' };
function follow(...turns: string[]) {
  return followModel(model, ...turns);
}
function followModel(scope: typeof model, ...turns: string[]) {
  const history: DiagnosticHistoryMessage[] = [];
  for (const text of turns) {
    history.push({ role: 'user', content: text });
    const result = sriInquiry(history, scope);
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

test('dated cover issues are exact calendar dates and never a shortened catalog date', () => {
  for (const issue of ['L5', 'A12', '10JUL2026', '29FEB2024']) assert.ok(validManualIssue(issue), issue);
  for (const issue of ['31APR2026', '29FEB2026', '00JUL2026', '10JUL26', '10XYZ2026', '10jul2026', 'A123']) {
    assert.equal(validManualIssue(issue), false, issue);
  }
  assert.equal(archiveModelKey('6M 095'), archiveModelKey('6M 95'));
  assert.notEqual(archiveModelKey('6M 95'), archiveModelKey('6095M'));
  assert.notEqual(archiveModelKey('6M 125'), archiveModelKey('6125M'));
});

test('6M 125 retains the exact book, CommandQuad variant and retrofit kit', () => {
  const tractor = { ...model, model: '6M 125' };
  const ask = (...turns: string[]) => followModel(tractor, ...turns);
  const q = '欧洲版随车手册 OMAL243791 10JUL2026。CommandQuad 40 km/h 版 24/24，SRI 725 mm，常规挡 A1 挡，理论车速是多少？';
  assert.equal(key(q), '表速配置cm4024xs＋表速胎径725＋表速挡位a1');
  assert.equal(key('约翰迪尔6M 125 ' + q), key(q));
  assert.equal(key(q.replace('CommandQuad', 'CommandQuad PLUS')), '表速配置cq4024xs＋表速胎径725＋表速挡位a1');
  assert.equal(key(q.replace('CommandQuad', 'CommandQuad PLUS EcoShift')), '表速配置ce4024xs＋表速胎径725＋表速挡位a1');
  assert.equal(key(q + '还是 CommandQuad PLUS'), '');
  assert.equal(key(q.replace('10JUL2026', '10JUL26')), '');
  const setup = ['我这车A1挡能跑多快', '爬行挡，AutoQuad PLUS，40公里，24/24'];
  const turns = [...setup, 'OMAL243791 10JUL2026'];
  assert.match(ask(...turns)?.reply?.questions[0]?.text ?? '', /后来装/);
  assert.equal(key(ask(...turns, '后来装的', '725')!.question!), '表速配置aq4024hc＋表速胎径725＋表速挡位a1');
  assert.equal(key(ask(...turns, '出厂就有', '725')!.question!), '表速配置aq4024wc＋表速胎径725＋表速挡位a1');
  assert.equal(ask(...turns, '不清楚')?.reply?.questions.length, 0);
  assert.equal(ask(...turns, '出厂未配爬行变速箱'), undefined);
  assert.equal(ask(...setup, 'OMAL243791 09JUL2026'), undefined);
  assert.equal(ask(...setup, 'OMAL24 3791 10JUL2026'), undefined);
  assert.equal(ask(...turns, '后来装的', '7 25'), undefined);
});

test('a two-digit catalog year prompts for the actual cover date without losing the gear', () => {
  const ask = (...turns: string[]) => followModel({ ...model, model: '6M 125' }, ...turns);
  const full = first.replace('OMAL226005 A0', 'OMAL243791 10JUL2026');
  const short = full.replace('10JUL2026', '10JUL26');
  assert.match(ask(short)?.reply?.questions[0]?.text ?? '', /四位年份/);
  assert.equal(ask(short, '10jul2026')?.question?.includes('OMAL243791 10JUL2026'), true);
  assert.equal(key(ask(short, '10JUL2026')!.question!), key(full));
  assert.equal(ask(short, 'OMAL243722 10JUL2026'), undefined);
  assert.equal(ask(short, '10JUL26'), undefined);
  assert.match(ask(short, '09JUL2026')?.reply?.understanding ?? '', /版次不符/);
  assert.equal(ask(short, '1 0JUL2026'), undefined);
  assert.equal(ask(short, '不清楚')?.reply?.questions.length, 0);
  const turns = ['一挡能跑多快', 'A1', '常规挡，PowrQuad PLUS，30公里，16/16', 'OMAL243791 10JUL26'];
  assert.match(ask(...turns)?.reply?.questions[0]?.text ?? '', /四位年份/);
  assert.equal(key(ask(...turns, '封面是10JUL2026', '700')!.question!), key(full));
  assert.equal(ask(...turns, 'OMAL243722 10JUL2026'), undefined);
  assert.equal(ask(...turns, '不清楚')?.reply?.questions.length, 0);
});

test('SRI citations take the specific verified cell after the whole-book scope', () => {
  const cell = '仅限约翰迪尔 6M 110、6M 125、6M 130、6M 140、6M 150 的 OMAL243791 10JUL2026 英文欧洲／出口版随车手册，' +
    '封面列 4045G、4045L、4045U，按随车配置核对，变速箱与轮胎按原表。适用年款及范围为 MY27 起，MX 车架。' +
    '6M 110 和 125 配 4045G，6M 130 和 140 配 4045U 或 4045L，6M 150 配 4045U。';
  const row = {
    source: '', heading: '', text: '', entryId: 'KB-JD-6M-OMAL243791-10JUL2026-SRI-P199-001',
    requiredManualNumber: 'OMAL243791', requiredManualIssue: '10JUL2026', locator: 'PDF物理第199页，印刷第50D-4页',
    models: ['6M 110', '6M 125', '6M 130', '6M 140', '6M 150'], requiredMarket: 'EU' as const,
    scopeBoundary: '仅限约翰迪尔 6M 110、6M 125 等目录机型。厂家目录另列 MY25-。\n' + cell,
  };
  const link = sriSpeedReference(row, '6m125');
  assert.ok(link);
  assert.match(link.citation, /6M 125 欧洲／出口版（4 缸 4045G，MY27 起，MX 车架）/);
  assert.doesNotMatch(link.citation, /MY25|6M 110|4045U/);
  assert.ok(link.citation.includes(row.locator) && link.citation.includes(row.entryId));
  assert.match(sriSpeedReference(row, '6M 140')!.conditions, /4045U 或 4045L/);
  assert.equal(sriSpeedReference(row, '6125M'), undefined);
  assert.equal(sriSpeedReference({ ...row, scopeBoundary: cell.split('。')[0] }, '6M 125'), undefined);
});

test('six-cylinder and high-crop inquiries retain the exact book and CommandQuad version', () => {
  const ask = (modelName: string, ...turns: string[]) => followModel({ ...model, model: modelName }, ...turns);
  const query = '随车手册 OMAL243877 03JUL2026。CommandQuad EcoShift 40 km/h 版 20/20，SRI 1000 mm，常规挡 ER4 挡，理论车速是多少？';
  assert.equal(key(query), '表速配置cs4020xs＋表速胎径1000＋表速挡位er4');
  assert.notEqual(key(query.replace(' EcoShift', ' PLUS EcoShift')), key(query));
  assert.notEqual(key(query.replace(' EcoShift', '')), key(query));
  assert.equal(key(query.replace('CommandQuad', 'CommandQuad 或 CommandQuad PLUS')), '');
  const compactDate = query.replace('03JUL2026', '03JUL26');
  assert.match(ask('6M 220', compactDate)?.reply?.questions[0].text ?? '', /四位年份/);
  assert.equal(ask('6M 220', compactDate, '03JUL2026')?.question, query.normalize('NFKC'));
  assert.match(ask('6M 220', compactDate, '30JUN2026')?.reply?.understanding ?? '', /版次不符/);
  assert.equal(ask('6M 220', compactDate.replace('03JUL26', '30JUN26')), undefined);
  const turns = ['我这车一挡能跑多快', 'A1', '普通挡，PowrQuad PLUS，30公里，16/16', 'OMAL243842 30JUN26'];
  assert.match(ask('6MH 155', ...turns)?.reply?.questions[0].text ?? '', /四位年份/);
  assert.match(ask('6MH 155', ...turns, '03JUL2026')?.reply?.understanding ?? '', /版次不符/);
  assert.equal(key(ask('6MH 155', ...turns, '30JUN2026', '850')!.question!), '表速配置pq3016xs＋表速胎径850＋表速挡位a1');
  assert.match(ask('6M 210', '我这车一挡能跑多快')?.reply?.understanding ?? '', /没有覆盖 6M 210/);
  assert.notEqual(archiveModelKey('6MH 155'), archiveModelKey('6M 155'));
});

test('vehicle-specific engine lists are read only from the matched frame row', () => {
  const scopeBoundary = '仅限约翰迪尔 6M 145、6M 155 的 OMAL243877 03JUL2026 英文欧洲／出口版随车手册，' +
    '封面列 6068B、6068G、6068L、6068U，按随车配置核对，变速箱与轮胎按原表。适用年款及范围为 MY25 起，MW 车架。' +
    '6M 145 配 6068U，6M 155 配 6068U 或 6068L 或 6068G。';
  const row = {
    source: '', heading: '', text: '', entryId: 'KB-JD-6M-OMAL243877-03JUL2026-SRI-P242-001',
    requiredManualNumber: 'OMAL243877', requiredManualIssue: '03JUL2026', locator: 'PDF物理第242页，印刷第50DB-1页',
    models: ['6M 145', '6M 155'], requiredMarket: 'EU' as const, scopeBoundary,
  };
  assert.match(sriSpeedReference(row, '6M145')!.conditions, /6 缸 6068U，MY25 起，MW 车架/);
  assert.match(sriSpeedReference(row, '6m155')!.conditions, /6 缸 6068U 或 6068L 或 6068G，MY25 起/);
  assert.equal(sriSpeedReference(row, '6MH 155'), undefined);
  assert.equal(sriSpeedReference({ ...row, scopeBoundary: scopeBoundary.replace('6M 145 配', '6M 155 配') }, '6M 155'), undefined);
  assert.equal(sriSpeedReference({ ...row, scopeBoundary: scopeBoundary.replace('配 6068U，', '配 4045G，') }, '6M 145'), undefined);
});

test('short gear and cover replies preserve the user-declared tractor without a prefilled model', () => {
  const messages: DiagnosticHistoryMessage[] = [];
  function send(content: string) {
    messages.push({ role: 'user', content });
    const { scope } = resolveDiagnosticContext(messages, { machineType: '拖拉机' });
    const answer = sriInquiry(messages, scope);
    if (answer?.reply) messages.push({ role: 'assistant', content: answer.reply.understanding + answer.reply.questions[0]?.text });
    return { scope, answer };
  }
  const turns = ['约翰迪尔6MH 155我这车一挡能跑多快', 'A1', '普通挡，PowrQuad PLUS，30公里，16/16', 'OMAL243842 30JUN26', '30JUN2026'];
  for (const turn of turns) {
    const { scope, answer } = send(turn);
    assert.equal(scope.model, '6mh155', turn);
    assert.equal(answer?.reply?.questions.length, 1, turn);
  }
  const before = messages.slice();
  assert.equal(key(send('SRI 850 mm').answer!.question!), '表速配置pq3016xs＋表速胎径850＋表速挡位a1');
  const change = resolveDiagnosticContext([...before, { role: 'user', content: '换一台，约翰迪尔 6M 220' }], {});
  assert.equal(change.scope.model, '6m220');
});

test('6M 的目录标记不能代替印次，PowrQuad 的出厂状态须逐本核实', () => {
  const query = '欧洲版随车手册 OMAL232873 J5。PowrQuad 40 km/h 版 24/24，SRI 700 mm，常规挡 A1 挡，理论车速是多少？';
  const short = query.replace('J5', '01OCT25');
  const withCreeper = query.replace('SRI', '出厂配爬行变速箱，SRI');
  const without = withCreeper.replace('出厂配', '出厂未配');
  assert.match(follow(short)?.reply?.questions[0].text ?? '', /ISSUE/);
  assert.match(follow(short, 'J5')?.reply?.questions[0].text ?? '', /出厂/);
  assert.equal(key(follow(short, 'J5', '出厂就有')!.question!), key(withCreeper));
  assert.equal(key(follow(query, '出厂时没有')!.question!), key(without));
  assert.equal(follow(query, '不清楚')?.reply?.questions.length, 0);
  assert.equal(follow(query, '现在刹不住'), undefined);
  assert.equal(follow(short, 'OMAL219616 L4'), undefined);
  assert.equal(follow(short, '01OCT25'), undefined);
  assert.equal(follow(short, 'J 5'), undefined);
  assert.equal(follow(withCreeper)?.question, withCreeper.normalize('NFKC'));
  assert.equal(follow(without)?.question, without.normalize('NFKC'));
  const earlier = query.replace('232873 J5', '219616 L4');
  assert.equal(follow(earlier)?.question, earlier.normalize('NFKC'));
  assert.match(follow(earlier.replace('L4', 'D0'))?.reply?.questions[0].text ?? '', /ISSUE/);
  assert.equal(follow(earlier.replace('L4', 'D0'), 'ISSUE L4')?.question, earlier.normalize('NFKC'));
  const turns = ['A1挡一般能跑多快', '常规挡，PowrQuad，40公里，24/24', 'OMAL232873 01OCT25'];
  assert.match(follow(...turns)?.reply?.questions[0].text ?? '', /ISSUE/);
  assert.equal(key(follow(...turns, 'J5', '出厂没有', '700')!.question!), key(without));
  assert.equal(follow(...turns, 'OMAL219616 L4'), undefined);
});

test('爬行限制须来自所选分册，发动机提示只列实车对应的机型', () => {
  const note = '切换爬行传动前须停稳并踩下离合器，超过 1000 rpm 禁止接合。D 段及以上、入土且需高牵引力的机具作业禁用。';
  const cell = '仅限约翰迪尔 6110M、6155M 的 OMAL232873 J5 英文欧洲／出口版随车手册，' +
    '封面列 4045U、4045G、6068U、6068G，按随车配置核对，变速箱与轮胎按原表。' +
    '适用年款及范围为 仅开放式驾驶台 MY20 起。6110M 配 4045G 或 4045U，6155M 配 6068G 或 6068U。爬行限制：' + note;
  const row = {
    source: '', heading: '', text: '', entryId: 'KB-JD-6M-OMAL226029-A0-SRI-P96-065',
    requiredManualNumber: 'OMAL232873', requiredManualIssue: 'J5', locator: 'PDF物理第93页，印刷第50D-3页',
    models: ['6110M', '6155M'], requiredMarket: 'EU' as const, scopeBoundary: cell,
  };
  assert.match(sriSpeedReference(row, '6110m')!.conditions, /4 缸 4045G 或 4045U，仅开放式驾驶台 MY20 起/);
  assert.match(sriSpeedReference(row, '6155M')!.conditions, /6 缸 6068G 或 6068U/);
  assert.equal(sriSpeedReference({ ...row, scopeBoundary: cell.replace('6155M 配 6068G', '6155M 配 4045G') }, '6155M'), undefined);
  assert.equal(sriSpeedReading(row, '爬行挡。'), '爬行挡。' + note);
  assert.equal(sriSpeedReading(row, '常规挡。'), '常规挡。');
  assert.equal(sriSpeedReading({ ...row, scopeBoundary: '' }, '爬行挡。'), '爬行挡。');
});

test('indexed SRI reverse rows use the printed SyncroPlus 12/4 gear without an inferred ordinal', () => {
  const sheet = '欧洲版随车手册 OMAL213150 L4。SyncroPlus 30 km/h 版 12/4，SRI 700 mm，常规挡 AR 挡，理论车速是多少？';
  const expected = '表速配置sy3012xs＋表速胎径700＋表速挡位ar';
  assert.equal(key(sheet), expected);
  assert.equal(key(sheet.replace('AR 挡', '倒车 A区 R挡')), expected);
  assert.equal(key(sheet.replace('AR 挡', '前进 D3 挡')), expected.replace('ar', 'd3'));
  for (const bad of ['AR1 挡', '前进 AR 挡', 'ER 挡', 'A4 挡', 'A 挡', 'R 挡']) {
    assert.equal(key(sheet.replace('AR 挡', bad)), '', bad);
  }
  assert.equal(key(sheet.replace('12/4', '16/16')), '');
  assert.equal(key(sheet.replace('常规挡 AR', '爬行挡 DR')), '');
  assert.equal(key(sheet.replace('SyncroPlus', 'PowrQuad')), '');
  const ask = (...turns: string[]) => followModel({ ...model, model: '6105M' }, ...turns);
  assert.match(ask(sheet.replace('L4', 'L5'))?.reply?.questions[0].text ?? '', /ISSUE/);
  assert.equal(key(ask(sheet.replace('L4', 'L5'), '封面是 L4')!.question!), expected);
  assert.match(ask(sheet.replace('AR 挡', 'AR1 挡'))?.reply?.understanding ?? '', /区段和 R/);
  assert.match(ask(sheet.replace('OMAL213150', 'OMAL333333'))?.reply?.understanding ?? '', /核对随车手册/);
  const turns = ['我这台车 AR 挡跑多快呀', '常规挡', 'SyncroPlus', '30 公里'];
  assert.deepEqual(ask(...turns)?.reply?.questions[0].options, ['12/4', '不清楚']);
  assert.equal(key(ask(...turns, '补充：12/4', 'OMAL213150', 'L4', '700')!.question!), expected);
});

test('four Deere download markers ask for the cover ISSUE and keep the selected tractor', () => {
  for (const [tractor, book, catalog, cover] of [
    ['6105M', 'OMAL213150', 'L5', 'L4'], ['6115R', 'OMAL212524', 'K3', 'L4'],
    ['6105R', 'OMAL212532', 'K3', 'L4'], ['6110MC', 'OMAL216276', 'J3', 'L4'],
  ]) {
    const context = { ...model, model: tractor };
    const prompt = first.replace('OMAL226005 A0', book + ' ' + catalog);
    assert.match(followModel(context, prompt)?.reply?.questions[0].text ?? '', /ISSUE/, prompt);
    assert.equal(followModel(context, prompt, catalog)?.question, undefined);
    const final = followModel(context, prompt, '封面是 ' + cover)?.question;
    assert.ok(final?.includes(book + ' ' + cover));
    assert.equal(key(final), key(prompt));
  }
});

test('SRI engine variants are local to one edition and include exhaust-system restrictions', () => {
  const prefix = '仅限约翰迪尔 6105M、6140M 的 OMAL213150 L4 英文欧洲／出口版随车手册，发动机按规格表逐型核对，变速箱与轮胎按原表。';
  const scopeBoundary = prefix + '适用范围依随车印次核对。6105M 配 4045HL497 或 4045HL289，6140M 配 4045HL496 或 6068HL286。' +
    '其中 4045HL289、6068HL286 仅用于无尾气净化系统的对应机型。';
  const row = {
    source: 'manual', heading: 'SRI', text: '', entryId: 'KB-JD-6M-OMAL213126-L5-SRI-P100-001',
    requiredManualNumber: 'OMAL213150', requiredManualIssue: 'L4', requiredMarket: 'EU' as const,
    locator: 'PDF物理第110页，印刷第45-4页', models: ['6105M', '6140M'], scopeBoundary,
  };
  const a = sriSpeedReference(row, '6105M')?.conditions;
  const b = sriSpeedReference(row, '6140M')?.conditions;
  assert.match(a ?? '', /4 缸 4045HL497 或 4 缸 4045HL289，仅限无尾气净化系统/);
  assert.match(b ?? '', /4 缸 4045HL496 或 6 缸 6068HL286，仅限无尾气净化系统/);
  assert.doesNotMatch(a ?? '', /6068/);
  assert.doesNotMatch(b ?? '', /4045HL289/);
  assert.equal(sriSpeedReference({ ...row, scopeBoundary: scopeBoundary.split('其中')[0] }, '6105M'), undefined);
  assert.equal(sriSpeedReference({ ...row, scopeBoundary: scopeBoundary.replace('6105M 配', '6125M 配') }, '6105M'), undefined);
});

test('旧表与传动规格不一致时只解释精确命中项，不能替换邻近挡位或机型', () => {
  const q = '欧洲版随车手册 OMAL226282 A0。PowrQuad PLUS 30 km/h 版 16/16，SRI 750 mm，常规挡 A1 挡，理论车速是多少？';
  const row = {
    heading: '', source: '', entryId: 'KB-JD-6MC-RC-OMAL226282-A0-SRI-P86-001',
    applicability: 'matched' as const,
    scopeBoundary: '挡位表与传动规格页范围不一致，具体速度待核实。',
    text: '- 图表边界：表速配置pq3016xs＋表速胎径750＋表速挡位a1｜具体速度待核实。',
  };
  assert.ok(sriConflictingRow(row, q));
  for (const question of [q.replace('A1', 'AR1'), q.replace('750', '700'), q.replace('常规', '爬行'), '这格有问题吗']) {
    assert.equal(sriConflictingRow(row, question), false);
  }
  assert.equal(sriConflictingRow({ ...row, applicability: 'pending' }, q), false);
  assert.equal(sriConflictingRow({ ...row, text: row.text.replace('边界', '查值') }, q), false);
  assert.equal(sriConflictingRow({ ...row, text: row.text + '\n' + row.text }, q), false);
});

test('6R 表格保留完整封面日期，AutoQuad PLUS 40 的原配情况独立于当前挡位', () => {
  const mx = { ...model, model: '6R 110' };
  const request = '6R 110 随车手册 OMAL234790 07AUG2026。AutoQuad PLUS 40 km/h 版 24/24，SRI 700 mm，常规挡 A1 挡，理论车速是多少？';
  assert.equal(key(request), '表速配置aq4024xs＋表速胎径700＋表速挡位a1');
  assert.match(followModel(mx, request)?.reply?.questions[0].text ?? '', /出厂时有没有配/);
  const short = request.replace('07AUG2026', '07AUG26');
  assert.match(followModel(mx, short)?.reply?.questions[0].text ?? '', /完整日期/);
  const answered = followModel(mx, short, '封面是 07AUG2026', '出厂未配爬行变速箱')?.question;
  assert.ok(answered?.includes('OMAL234790 07AUG2026'));
  assert.equal(key(answered!), '表速配置aq4024ns＋表速胎径700＋表速挡位a1');
  assert.equal(followModel(mx, request, '后装爬行变速箱')?.question, undefined);
  assert.equal(followModel(mx, request.replace('常规挡', '爬行挡'), '出厂未配爬行变速箱')?.question, undefined);
  assert.match(followModel(mx, request.replace('6R 110', '6R 120'))?.reply?.understanding ?? '', /型号和已选机型不一致/);
  assert.equal(followModel(mx, request.replace('40 km/h', '50 km/h'))?.question, request.replace('40 km/h', '50 km/h').normalize('NFKC'));
  assert.match(followModel({ ...model, model: '6R 185' }, '我这车一挡能跑多快')?.reply?.understanding ?? '', /没有列出 6R 185/);
});

test('6R 口语追问区分出厂配置和后装，其他表按原字段查证', () => {
  const mx = { ...model, model: '6R 110' };
  const start = ['我这车一挡能跑多快', 'A1', '常规挡', 'AutoQuad PLUS', '40', '24/24', 'OMAL234790 07AUG2026'];
  const prompt = followModel(mx, ...start)?.reply?.questions[0];
  assert.deepEqual(prompt?.options, ['出厂配爬行变速箱', '出厂未配爬行变速箱', '不清楚']);
  const answer = followModel(mx, ...start, '原厂带的', '700')?.question;
  assert.equal(key(answer ?? ''), '表速配置aq4024ws＋表速胎径700＋表速挡位a1');
  const mr = { ...model, model: '6R 195' };
  const direct = followModel(mr, '常规挡能跑多快', 'BR2', 'DirectDrive', '50', '24/24', 'OMAL234699 07AUG2026', '975')?.question;
  assert.equal(key(direct ?? ''), '表速配置dd5024xs＋表速胎径975＋表速挡位br2');
});

test('6R 的待核原因只说明所查分册、表题和条件，不能落到相邻传动或挡位', () => {
  const q = '欧洲版 OMAL234790 07AUG2026。AutoQuad PLUS 50 km/h 版 24/24，SRI 700 mm，常规挡 A1 挡，理论车速是多少？';
  assert.match(sriMissReason(q, '6R 110') ?? '', /50D-16.*限速脚注/);
  assert.match(sriMissReason(q.replace('欧洲版', '北美版'), '6R 110') ?? '', /市场不一致/);
  assert.equal(sriMissReason(q.replace('07AUG2026', '07AUG26'), '6R 110'), undefined);
  assert.equal(sriMissReason(q.replace('700', '750'), '6R 110'), undefined);
  assert.equal(sriMissReason(q.replace('A1', 'A8'), '6R 110'), undefined);
  assert.equal(sriMissReason(q.replace('OMAL234790', 'OMAL219392'), '6R 110'), undefined);
  assert.equal(sriMissReason(q.replace('理论车速是多少', '行驶速度突然下降要怎么修'), '6R 110'), undefined);
  const na = q.replace('欧洲版 OMAL234790', '北美版 OMAL234828');
  assert.match(sriMissReason(na, '6R 150') ?? '', /封面.*出版目录/);
  const six = q.replace('OMAL234790', 'OMAL234699').replace('50 km', '40 km')
    .replace('AutoQuad PLUS', 'DirectDrive').replace('700', '925').replace('A1', 'CR7');
  assert.match(sriMissReason(six, '6R 195') ?? '', /50D-19.*两个单位/);
  assert.equal(sriMissReason(six.replace('CR7', 'CR6'), '6R 195'), undefined);
  assert.equal(sriMissReason(six, '6R 165'), undefined);
});

test('6R 表中方向和挡号矛盾时先核对，保留原表配置并只接受用户重报的挡号', () => {
  const mx = { ...model, model: '6R 110' };
  const q = '欧洲版随车手册 OMAL234790 07AUG2026。AutoQuad PLUS 40 km/h 版 24/24，出厂配爬行变速箱，SRI 700 mm，常规挡 倒车 A1 挡，理论车速是多少？';
  assert.equal(key(q), '');
  for (const stem of [q, q.replace('倒车 A1', '前进 AR1'), q.replace('倒车', '后退')]) {
    const prompt = followModel(mx, stem)?.reply;
    assert.match(prompt?.understanding ?? '', /方向和挡号对不上/);
    assert.equal(prompt?.questions.length, 1);
    assert.match(prompt?.questions[0].text ?? '', /前进还是倒车/);
    assert.equal(followModel(mx, stem, '不清楚')?.question, undefined);
    assert.equal(key(followModel(mx, stem, 'AR1')!.question!), '表速配置aq4024ws＋表速胎径700＋表速挡位ar1');
    assert.equal(key(followModel(mx, stem, 'A1')!.question!), '表速配置aq4024ws＋表速胎径700＋表速挡位a1');
    assert.equal(followModel(mx, stem, 'B1 但是刹不住车')?.question, undefined);
  }
  assert.equal(followModel(mx, q + '方向失灵了')?.question, undefined);
  assert.equal(key(followModel(mx, q.replace('倒车', '前进'))!.question!), '表速配置aq4024ws＋表速胎径700＋表速挡位a1');
});

test('6R 和 6M 的封面印次与目录标记分开处理，追问时保留车速表的配置', () => {
  for (const [tractor, book, catalog] of [
    ['6140R', 'OMETN78900', 'F4'], ['6150M', 'OMAL213186', 'L5'], ['6170M', 'OMAL213190', 'F4'],
  ]) {
    const context = { ...model, model: tractor };
    const prompt = '手册 ' + book + ' ' + catalog + '。PowrQuad PLUS 40 km/h 版 20/20，SRI 925 mm，常规挡 A1 挡，理论车速是多少？';
    assert.equal(key(prompt), '表速配置pq4020xs＋表速胎径925＋表速挡位a1');
    assert.match(followModel(context, prompt)?.reply?.questions[0].text ?? '', /ISSUE/);
    assert.equal(followModel(context, prompt, catalog)?.question, undefined);
    const final = followModel(context, prompt, '封面是 L4')?.question;
    assert.ok(final?.includes(book + ' L4'));
    assert.equal(key(final), key(prompt));
    assert.equal(key(prompt + '再查 875'), '');
  }
});

test('两册 925 列的爬行倒挡无法按英里栏判为零，不能跨机型、印次或区段解释', () => {
  for (const [book, tractor] of [['OMAL211531 L3', '6140R'], ['OMAL213190 L4', '6150M']]) {
    const q = '北美版手册 ' + book + '。PowrQuad PLUS 30 km/h 版 16/16，SRI 925 mm，爬行挡 BR2 挡，跑多快？';
    assert.match(sriMissReason(q, tractor) ?? '', /45-5.*两种单位.*零值/);
    for (const other of [q.replace('BR2', 'DR2'), q.replace('BR2', 'B2'), q.replace('925', '875'),
      q.replace(' L', ' F'), q.replace('北美版', '欧洲版'), q.replace('爬行', '常规')]) {
      assert.doesNotMatch(sriMissReason(other, tractor) ?? '', /零值/);
    }
    assert.equal(sriMissReason(q, '6170M'), undefined);
  }
  const eu = '欧洲版手册 OMETN78900 L4。AutoQuad PLUS EcoShift 40 km/h 版 20/20，SRI 925 mm，常规挡 A1 挡，跑多快？';
  assert.match(sriMissReason(eu, '6150R') ?? '', /Amps/);
  assert.match(sriMissReason(eu.replace('A1', 'ER3'), '6150R') ?? '', /缺少 R/);
  assert.equal(sriMissReason(eu.replace('A1', 'B1'), '6150R'), undefined);
  assert.equal(sriMissReason(eu.replace('78900', '78776'), '6150R'), undefined);
});

test('六缸车速表按当前引用筛选发动机，保留无尾气净化系统的条件', () => {
  const scopeBoundary = '仅限约翰迪尔 6150M 的 OMAL213186 L4 英文欧洲／出口版随车手册，发动机按规格表逐型核对，变速箱与轮胎按原表。' +
    '适用范围依随车印次核对。6150M 配 6068HL490 或 6068HL286。6068HL286 仅用于无尾气净化系统的对应机型。';
  const row = {
    source: 'manual', heading: 'SRI', text: '', entryId: 'KB-JD-6M-OMAL213162-L5-SRI-P96-001',
    requiredManualNumber: 'OMAL213186', requiredManualIssue: 'L4', requiredMarket: 'EU' as const,
    locator: 'PDF物理第99页，印刷第45-4页', models: ['6150M'], scopeBoundary,
  };
  assert.match(sriSpeedReference(row, '6150M')?.conditions ?? '', /6 缸 6068HL490 或 6 缸 6068HL286，仅限无尾气净化系统/);
  assert.equal(sriSpeedReference(row, '6170M'), undefined);
  assert.equal(sriSpeedReference({ ...row, scopeBoundary: scopeBoundary.split('。6068HL286')[0] }, '6150M'), undefined);
  assert.equal(sriSpeedReference({ ...row, scopeBoundary: scopeBoundary.replace('6068HL490', '4045HL490') }, '6150M'), undefined);
});

test('未知手册号仅对完整、单一的查表问题使用精确查询，不接管故障和危险场景', () => {
  const q = first.replace('OMAL226005', 'OMAL999999');
  assert.equal(unlistedSriLookup(q, model)?.question, q);
  assert.equal(unlistedSriLookup(first, model), undefined);
  for (const other of [q + '刹车失灵', q + '手册 OMAL225936 A0', q.replace('SRI 700 mm', ''), q + '我怎么修']) {
    assert.equal(unlistedSriLookup(other, model), undefined);
  }
  assert.equal(unlistedSriLookup(q, { ...model, brand: '久保田' }), undefined);
});

test('按表生成发动机映射时不跨印次、轮辋表、车速表或机型范围复用', () => {
  const engines = indexedTableEngines();
  const models = ['6110M', '6120M'];
  Object.freeze(models);
  const row = { entryId: 'KB-JD-6M-OMAL219616-L4-RIM-P292-001', requiredManualNumber: 'OMAL219616', models,
    scopeBoundary: '仅限约翰迪尔 6110M、6120M 的 OMAL219616 L4 英文欧洲版，发动机按规格表逐型核对，轮辋与轮胎按原表。6110M 配 4045HL500，6120M 配 4045HL503。' };
  const original = engines(row);
  assert.deepEqual(original, { '6110m': ['4045HL500'], '6120m': ['4045HL503'] });
  assert.equal(engines({ ...row, entryId: row.entryId + '2' }), original);
  const editable = [...models];
  for (const change of [{ requiredManualNumber: 'OMAL219392' }, { engineModel: '6045' },
    { scopeBoundary: row.scopeBoundary.replace('HL503', 'HL999') }, { models: ['6110M'] },
    { entryId: row.entryId.replace('RIM', 'SRI') }, { entryId: row.entryId + '-OLD' }, { models: editable }]) {
    assert.deepEqual(engines({ ...row, ...change }), sriModelEngines({ ...row, ...change }));
  }
  editable[1] = '6145M';
  assert.deepEqual(engines({ ...row, models: editable }), {});
  assert.deepEqual(engines(row), original);
  assert.notEqual(indexedTableEngines()(row), original);
});
