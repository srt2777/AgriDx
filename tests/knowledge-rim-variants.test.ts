import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rimInquiry } from '../server/diagnosis/rim-inquiry';
import { rimTreadSubjects, rimTreadReference } from '../server/knowledge/rim-tread';
import { sriModelEngines } from '../server/knowledge/sri-engines';

const machine = { brand: '约翰迪尔', model: '6135M' };
const query = '欧洲／出口版随车手册 OMAL219616 L4。三段式前桥，8 位标准轮辋，前胎 16.9R28，位置 8，前轮距是多少？';
function chat(...turns: string[]) {
  const history: { role: string; content: string }[] = [];
  let result: ReturnType<typeof rimInquiry>;
  for (const [index, text] of turns.entries()) {
    history.push({ role: 'user', content: text });
    result = rimInquiry(history, machine);
    if (index + 1 === turns.length) break;
    assert.ok(result?.reply?.questions[0], JSON.stringify(result));
    history.push({ role: 'assistant', content: result.reply.understanding + result.reply.questions[0].text });
  }
  return result;
}

test('三段式前桥的版本、未分版本表和轮辋位置数相互独立', () => {
  assert.equal(rimTreadSubjects(query).size, 0);
  assert.match(chat(query)!.reply!.questions[0].text, /前桥.*版本 1.*版本 2/);
  for (const [choice, digit] of [['补充：版本 1', 1], ['第二版', 2], ['版本 2', 2], ['未分版本表', 0]] as const) {
    const question = chat(query, choice)?.question;
    assert.ok(question);
    assert.deepEqual([...rimTreadSubjects(question)], ['轮辋表型3f' + digit + 'n8', '轮辋胎号16.9r28', '轮辋栏8']);
  }
  for (const suffix of ['不清楚', '版本 12', '版本 1 或 2', '版本 1，轮胎刚爆了', '前桥漏油']) {
    assert.equal(chat(query, suffix)?.question, undefined, suffix);
  }
  for (const q of [query + '能直接调吗', query.replace('三段式前桥', '三段式前桥版本 1 或 2'), query + '前轮没气了']) {
    assert.equal(chat(q), undefined);
  }
  const two = query.replace('8 位', '2 位').replace('位置 8', '位置 2').replace('前桥，', '前桥 ');
  assert.equal(rimTreadSubjects(two).size, 0);
  assert.match(chat(two)!.reply!.questions[0].text, /前桥.*版本 1/);
});

test('手册目录代号不能替代封面印次，补充判断仍保留用户提供的查表条件', () => {
  const complete = query.replace('前桥，', '前桥版本 1，');
  const paused = complete.replace('前桥版本', '前桥，版本');
  assert.equal(chat(paused.replace(' L4', ''), 'L4')?.question, paused);
  for (const number of ['OMAL219616', 'OMAL219620', 'OMAL219652']) {
    const q = complete.replace('OMAL219616', number);
    for (const pending of [q.replace(' L4', ''), q.replace('L4', 'D0')]) {
      assert.match(chat(pending)!.reply!.questions[0].text, /ISSUE/);
      assert.equal(chat(pending, 'ISSUE L4')?.question, q);
      for (const response of ['OMAL219392 L4', 'D0', 'L4，有人受伤了', '不确定']) {
        assert.equal(chat(pending, response)?.question, undefined);
      }
    }
  }
  const noBook = complete.split('。')[1];
  assert.equal(chat(noBook, 'OMAL219616 D0', 'L4')?.question, '随车手册 OMAL219616 L4。' + noBook);
  const spoken = ['我的6135M前轮距有多宽啊', '16.9R28', '8号', '补充：三段式前桥版本 2', '8 位标准轮辋', 'OMAL219616 D0'];
  assert.match(chat(...spoken)!.reply!.questions[0].text, /ISSUE/);
  assert.equal(chat(...spoken, 'L4')?.question, '随车手册 OMAL219616 L4。' + noBook.replace('版本 1', '版本 2'));
  assert.equal(chat(...spoken, 'L4，车在下坡')?.question, undefined);
});

test('发动机清单按手册和机型读取，无尾气净化的限定只跟随对应机型', () => {
  const view = {
    requiredManualNumber: 'OMAL219616', requiredManualIssue: 'L4', requiredMarket: 'EU',
    entryId: 'KB-JD-6M-OMAL219616-L4-RIM-P485-001', models: ['6135M', '6140M'],
    locator: 'PDF物理第485页，印刷第65-212页',
    scopeBoundary: '仅限约翰迪尔 6135M、6140M 的 OMAL219616 L4 英文欧洲／出口版随车手册，发动机按规格表逐型核对，轮辋与轮胎按原表。6135M 配 4045HL501 或 4045HL555，6140M 配 6068HL289。其中 6068HL289 仅用于无尾气净化系统的对应机型。',
  };
  assert.deepEqual(sriModelEngines(view), { '6135m': ['4045HL501', '4045HL555'], '6140m': ['6068HL289'] });
  assert.match(rimTreadReference(view, '6140M')!.conditions, /6068HL289，仅限无尾气净化系统/);
  assert.doesNotMatch(rimTreadReference(view, '6135m')!.conditions, /6068HL289|无尾气净化/);
  for (const scopeBoundary of [view.scopeBoundary.split('其中')[0], view.scopeBoundary.replace('4045HL555', '4045HL501'), view.scopeBoundary.replace('6140M 配', '6135M 配')]) {
    assert.deepEqual(sriModelEngines({ ...view, scopeBoundary }), {});
  }
});

test('自然语序和一次停顿不会改变轮辋参数，省略与冲突不能猜值', () => {
  const phrase = '我的约翰迪尔 6135M，欧洲版随车手册 OMAL219616 L4，三段式前桥，版本 1，8 位标准轮辋，前胎 16.9R28，位置 1 的前轮距是多少？';
  for (const prefix of ['我的', '我这台', '这辆', '']) {
    assert.deepEqual([...rimTreadSubjects(phrase.replace('我的', prefix))],
      ['轮辋表型3f1n8', '轮辋胎号16.9r28', '轮辋栏1']);
  }
  for (const variant of ['不确定版本 1', '版本 1 还是版本 2', '版本 11', '版本 1，后胎 16.9R28', '']) {
    assert.equal(rimTreadSubjects(phrase.replace('版本 1', variant)).size, 0);
  }
  assert.equal(rimTreadSubjects(phrase.replace('轮距是多少', '轮距怎么调')).size, 0);
});
