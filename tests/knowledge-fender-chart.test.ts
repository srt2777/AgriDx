import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fenderInquiry, fenderMiss } from '../server/diagnosis/fender-inquiry';
import { fenderIndexKeys } from '../server/knowledge/fender-chart';
import { rimTreadReference, rimTreadSubjects } from '../server/knowledge/rim-tread';

const machine = { brand: '约翰迪尔', model: '6110R' };
const query = '约翰迪尔 6110R，随车手册 OMAL225902 L1，两段式前桥 730，固定式挡泥板，前胎 10.5/80-18-R4，SRI 425，前轮距 176 厘米（69.2 英寸），转向限位和挡泥板位置表列多少？';
const keys = ['挡泥表型2f73', '挡泥胎号10.5/80-18-r4s425', '挡泥轮距176x69.2'];
const read = (text: string) => [...rimTreadSubjects(text, machine.model)];
function chat(...turns: string[]) {
  const history: { role: string; content: string }[] = [];
  let result: ReturnType<typeof fenderInquiry>;
  for (const [index, text] of turns.entries()) {
    history.push({ role: 'user', content: text });
    result = fenderInquiry(history, machine);
    if (index + 1 === turns.length) break;
    assert.ok(result?.reply?.questions[0], JSON.stringify(result));
    history.push({ role: 'assistant', content: result.reply.understanding + result.reply.questions[0].text });
  }
  return result;
}

test('固定和随动按不同列查，胎号保留结构、载用后缀与 SRI', () => {
  assert.deepEqual(read(query), keys);
  assert.deepEqual(read(query.replace('730', '735').replace('两段', '二节')), keys);
  assert.deepEqual(read(query.replace('固定', '随动')), ['挡泥表型2p73', keys[1], keys[2]]);
  assert.deepEqual(read(query.replace('两段式前桥 730', '三段式前桥，版本二 750')), ['挡泥表型3f750', keys[1], keys[2]]);
  assert.deepEqual(read(query.replace('10.5/80-18-R4', 'VF 480/65R28')), [keys[0], '挡泥胎号vf480/65r28s425', keys[2]]);
  assert.notDeepEqual(read(query.replace('-R4', '')), keys);
});

test('厘米仅匹配明确收录的单值别名，不按单位推算其余行', () => {
  const groups = keys.map(key => [key]);
  const short = read(query.replace('（69.2 英寸）', '')).join('＋');
  assert.equal(short, keys.slice(0, 2).join('＋') + '＋挡泥轮距176');
  assert.deepEqual(fenderIndexKeys(groups), [keys.join('＋')]);
  groups[2].push('挡泥轮距176');
  assert.deepEqual(fenderIndexKeys(groups), [keys.join('＋'), short]);
  assert.notDeepEqual(read(query.replace('69.2', '69.3')), keys);
});

test('机型、桥型、量纲、配置或使用意图冲突时不输出挡泥板查值键', () => {
  for (const text of ['后胎', '481/65R28', '英寸', 'AL225331', 'SRI 450', '随动式', '733',
    '我不确定', '现在转向失控', '帮我拧一下', '怎么拆', '能不能装', 'OMAL225926 L4']) assert.deepEqual(read(query + text), [], text);
  for (const [part, to] of [['6110R', '6110M'], ['730', '736'], ['两段式', '三段式'],
    ['两段式', '三段式前桥版本1'], ['L1', ''], ['SRI', ''], ['厘米', '毫米'], ['前胎', '后胎'],
    ['176', '-176'], ['69.2', '69.25'], ['176', '176.1'], ['730', '730.5'], ['固定式', '非固定式']]) {
    assert.deepEqual(read(query.replace(part, to)), [], part + ' ' + to);
  }
  assert.match(fenderMiss(query, '6175R'), /M60LD/);
  assert.match(fenderMiss(query.replace('OMAL225902 L1', 'OMAL226045 I9')), /英寸/);
});

test('随车册和桥型逐步补全，只采用用户提供的条件，不接续危险描述或其他车辆', () => {
  assert.match(chat('我想查一下前挡泥板位置')!.reply!.questions[0].text, /封面/);
  const full = chat('我想查一下前挡泥板位置', 'OMAL225902', 'L1', '两段式前桥', '730', '固定式', '10.5/80-18-R4', '425', '176厘米 69.2英寸');
  assert.deepEqual(read(full?.question ?? ''), keys);
  assert.match(full?.question ?? '', /随车手册 OMAL225902/);
  const compact = chat('我想查一下前挡泥板位置', 'OMAL225902 L1', '两段式前桥', '730', '固定式', '10.5/80-18-R4', '425', '176 厘米 69.2 英寸');
  assert.match(compact?.question ?? '', /随车手册 OMAL225902 L1/);
  assert.match(compact?.question ?? '', /表列多少/);
  const bare = chat('我想查一下前挡泥板位置 OMAL225902 L1', '两段式前桥', '730', '固定式', '10.5/80-18-R4', '425', '176 厘米 69.2 英寸');
  assert.ok(bare?.question && !bare.question.includes('随车手册'));
  assert.equal(chat('前挡泥板位置', '不清楚')?.reply?.questions.length, 0);
  assert.equal(chat('前挡泥板位置', '换了一台 6145M'), undefined);
  assert.equal(chat('前挡泥板位置', '方向失控'), undefined);
});

test('答复保留机型、市场、款年、前桥和读数页，完整定位不变', () => {
  const row = {
    entryId: 'KB-JD-6R-OMAL225902-L1-RIM-FND-P428-001', models: ['6110R', '6120R', '6130R'],
    requiredManualNumber: 'OMAL225902', requiredManualIssue: 'L1', requiredMarket: 'EU',
    scopeBoundary: '仅限约翰迪尔 6110R、6120R、6130R 的 OMAL225902 L1 英文欧洲版随车手册，MY18 起，封面列 4045U。只查 730、733、735。仅供查表。',
    locator: 'PDF物理第428页，印刷第80B-5页；PDF物理第430页，印刷第80B-7页',
  };
  const ref = rimTreadReference(row, '6110R');
  assert.ok(ref?.citation.includes('6110R 欧洲版，MY18 起') && ref.citation.includes('OMAL225902 L1，PDF物理第428页'));
  assert.ok(!ref.citation.includes('430') && row.locator.includes('430'));
  assert.equal(rimTreadReference(row, '6110M'), undefined);
  assert.equal(rimTreadReference({ ...row, requiredMarket: 'NA' }, '6110R'), undefined);
});

const historyBook = '约翰迪尔 6110R，随车手册 OMAL219396 L6 欧洲版，';
const scopeLine = '三段式前桥版本 1，735，固定式挡泥板，前胎 11.2R24，SRI 525，前轮距 1528 mm，';
const plate = historyBook + scopeLine + '挡泥板安装位置是多少？';

test('限位表值和位置组分开，保留对应机型前桥类别和原印毫米', () => {
  const pos = ['挡泥表型xb3b40p', '挡泥胎号11.2r24s525', '挡泥轮距1528'];
  assert.deepEqual(read(plate), pos);
  assert.deepEqual(read(plate.replace('挡泥板安装位置', '转向限位表值')), ['挡泥表型xb3b40s', pos[1], pos[2]]);
  assert.deepEqual(read(plate.replace('mm', '毫米')), pos);
  assert.deepEqual(read(plate.replace('735', '740')), []);
  assert.deepEqual([...rimTreadSubjects(plate.replace('6110R', '6120R').replace('735', '740'), '6120R')], pos);
  for (const value of ['三段式', '版本 1', '固定式', 'mm', '11.2R24', 'SRI 525', '735', 'L6']) {
    assert.deepEqual(read(plate.replace(value, '')), [], value);
  }
  for (const extra of ['我想自行调大限位', '转向突然失控', '已经断了', 'SRI 550', '740', '转向限位',
    '后轮', '前装载机加了配重', '怎么拆', '换了台车', 'L4', '15.2R24', 'OMAL219392']) {
    assert.deepEqual(read(plate + extra), [], extra);
  }
});

test('无 SRI 的原表只能使用原有栏目，双单位版本必须符合选列条件', () => {
  const early = '6140R 随车手册 OMETN78776 L3，前胎 340/85R28，前轮距 1714 mm，挡泥板位置是多少？';
  assert.deepEqual([...rimTreadSubjects(early, '6140R')], ['挡泥表型xeep', '挡泥胎号340/85r28', '挡泥轮距1714']);
  for (const extra of ['转向限位', '固定式', 'SRI 625', '两段式前桥', '英寸']) {
    assert.equal(rimTreadSubjects(early + extra, '6140R').size, 0);
  }
  const later = '6110M 随车手册 OMAL219616 L4，两段式前桥版本 2，730，固定式前挡泥板，前胎 270/80R36，SRI 650，前轮距 152 cm（59.9 英寸），转向限位表值是多少？';
  assert.deepEqual([...rimTreadSubjects(later, '6110M')], ['挡泥表型xa2f73s', '挡泥胎号270/80r36s650', '挡泥轮距152x59.9']);
  for (const omit of ['版本 2', '730', '固定式', '59.9 英寸', '152 cm', 'SRI 650']) {
    assert.equal(rimTreadSubjects(later.replace(omit, ''), '6110M').size, 0);
  }
});

test('辨认手册后按表头追问，机型、危险和不确定情况中断查值', () => {
  const turns = ['想查前挡泥板位置', 'OMAL219396 L6', '三段式前桥', '1', '735', '固定式', '11.2R24', '525', '1528 毫米'];
  const full = chat(...turns);
  assert.deepEqual(read(full?.question ?? ''), read(plate));
  assert.equal(chat(...turns.slice(0, -1), '不清楚')?.reply?.questions.length, 0);
  assert.equal(chat(...turns.slice(0, -1), '转向失控'), undefined);
  assert.equal(chat(...turns.slice(0, -1), '6120R'), undefined);
});

test('限位螺钉按有无前装载机精确选列，保留同表两数的原查询', () => {
  const prompt = (state: string) => query.replace('转向限位和挡泥板位置表列多少', state + '转向限位多长');
  for (const state of ['未安装前装载机', '没有前装载机', '不带前装载机', '无前装载机时']) {
    assert.deepEqual(read(prompt(state)), [keys[0] + 's0', keys[1], keys[2]]);
  }
  for (const state of ['带前装载机', '装了前装载机', '已安装前装载机', '有前装载机时']) {
    assert.deepEqual(read(prompt(state)), [keys[0] + 's1', keys[1], keys[2]]);
  }
  assert.deepEqual(read(prompt('')), keys);
  for (const state of ['无前装载机，有前装载机', '可能有前装载机', '有无前装载机',
    '装了前装载机怎么调整', '有前装载机时挡泥板位置和', '前装载机']) {
    assert.deepEqual(read(prompt(state)), [], state);
  }
});
