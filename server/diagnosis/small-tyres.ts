import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { canonicalBrand, type RetrievalContext } from '../knowledge/scope';
import { tyreFields, type TyreFields } from '../knowledge/small-tyre';

// SRC-DONGFENG-DF254-DF404-G2-6-EN, §2.4, p.20. These are fitment
// selectors only. A number can only be answered by an approved manual row.
const models = ['DF254G2-6', 'DF304G2-6', 'DF354G2-6', 'DF404G2-6'];
const fits: Record<string, string[]> = {
  前轮标配胎: ['6.00-16', '6.5-16', '6.50-16', '7.5-16'],
  前轮工业胎: ['28X9-15', '28X9-15', '10-16.5', '10-16.5'],
  前轮草坪胎: ['26X7.5-12-4', '26X7.5-12-4', '7.5-16', '7.5-16'],
  后轮标配胎: ['9.5-24', '11.2-24', '11.2-24', '12.4-24'],
  后轮另列选装胎: ['8.3-24', '9.5-24', '12.4-24', '11.2-24'],
  后轮工业胎: ['15-19.5NHS', '15-19.5NHS', '16.5-22.5NHS', '16.5-22.5NHS'],
  后轮草坪胎: ['11.2-20-4', '11.2-20-4', '12.4-24', '12.4-24'],
};
const axle = '要查前轮还是后轮？';
const size = '胎侧完整规格怎么写？';
const kind = '实际装的是标配胎、草坪胎、工业胎，还是另列的选装胎？';
function missing(d: TyreFields) {
  return !d.axle ? axle : !d.size ? size : !d.tyre ? kind : undefined;
}

export function smallTyreInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext):
    { question: string; query: string; reply?: undefined } | { reply: DiagnosticReply; question?: undefined; query?: undefined } | undefined {
  const id = scope.model?.trim().toUpperCase();
  if (!id || !history.length || scope.faultCodes?.length || scope.engineModel || scope.machineType && scope.machineType !== '拖拉机') return;
  const index = models.findIndex(m => m === id || m.replace('-', '') === id);
  const isSF = /^SF24[04]$/.test(id);
  if (index < 0 && !isSF || scope.brand && canonicalBrand(scope.brand) !== (isSF ? '时风' : '东风')) return;
  const model = models[index] ?? id;
  const topic = model + ' 轮胎气压';
  const reply = (message: string, field?: string) => {
    const result: DiagnosticReply = {
      topic, understanding: topic + '。' + message, supportLevel: 'none',
      causes: [], questions: field ? [{ text: field, ...(field === axle ? { options: ['前轮', '后轮'] } : {}) }] : [],
      suggestions: [], sourceNote: '需核对实装轮胎、载荷和随车资料。',
    };
    return { reply: result };
  };
  const last = history.at(-1)!;
  if (last.role !== 'user') return;
  if (isSF) {
    const plain = last.content.normalize('NFKC').toUpperCase().replace(/时风/g, '').replace(id, ' ');
    const sf = tyreFields(plain.replace(/(胎压|气压)(?:上限|最高)/, '$1'));
    if (!sf || sf.model) return;
    if (sf.axle === '后轮' || sf.size || sf.tyre) {
      return reply('没有足够资料确认这组轮胎的工作胎压。请按实装轮胎、轮辋和实际载荷核对厂家允许值。');
    }
    // Retrieve the two-page discrepancy itself, retaining the original
    // user turn in the risk router. No pressure is specified by this rule.
    const question = '时风 ' + id + ' 手册列的胎压上限是多少？';
    return { query: question, question };
  }
  // A short correction of wheel position invalidates both size and type.
  // Only a preceding tyre answer for this model can open another lookup.
  const prior = history.at(-2);
  const wheelOnly = /^(?:(?:说)?错了[，,]?|改问|换成|原来|其实|不是[前后](?:轮|胎)[，,]?|那|再问)?(?:是)?([前后])(?:轮|胎|轮胎)(?:的)?(?:呢)?[啊？?。！!]*$/;
  const follow = wheelOnly.exec(last.content.trim());
  const recentRow = (turn: DiagnosticHistoryMessage | undefined) => turn?.role === 'assistant' &&
    turn.content.includes('KB-DONGFENG-DF254-DF404-G2-6-EN-FIELD-P020-') &&
    turn.content.includes('表列气压') && turn.content.toUpperCase().includes(model.replace('-', ''));
  if (follow && (recentRow(prior) || prior?.role === 'assistant' && prior.content.includes(topic) &&
      (prior.content.includes(size) || prior.content.includes(kind)))) {
    return reply('重新核对' + follow[1] + '轮，胎号和胎种都按这个轮位确认。', size);
  }
  let start = history.length - 1;
  while (start >= 2 && history.length - start < 7) {
    const prev = history[start - 1];
    if (prev.role !== 'assistant' || !prev.content.includes(topic) ||
        ![axle, size, kind].some(field => prev.content.includes(field))) break;
    start -= 2;
    if (wheelOnly.test(history[start].content.trim()) && prev.content.includes('重新核对')) break;
  }
  if (history[start].role !== 'user') return;
  const restart = wheelOnly.exec(history[start].content.trim());
  const fields = restart && start + 1 < history.length && history[start + 1].content.includes('重新核对' + restart[1] + '轮')
    ? tyreFields(restart[1] + '轮胎压多少') : tyreFields(history[start].content);
  if (!fields || fields.model && fields.model !== model) return;
  for (let i = start + 2; i < history.length; i += 2) {
    const requested = missing(fields);
    if (!requested || !history[i - 1].content.includes(requested) || history[i].role !== 'user') return;
    const value = history[i].content;
    const extra = tyreFields(value, false);
    if (!extra) {
      if (/^(?:我也?)?(?:看不清|不知道|不太清楚|不清楚|没看清|记不清)(?:是什么胎|啥胎|了|规格)?[。！!？?]?$/.test(value.trim())) {
        return reply('先不要按相近胎号猜压力。可核对已有的胎侧照片和装车记录，或让轮胎服务人员确认。');
      }
      return;
    }
    if (extra.model && extra.model !== model) return;
    for (const key of ['axle', 'size', 'tyre'] as const) {
      if (extra[key] && fields[key] && extra[key] !== fields[key]) return reply('前后提供的轮位、胎号或胎种有出入。请重新确认同一个轮胎的信息。');
      if (extra[key]) fields[key] = extra[key];
    }
  }
  const field = missing(fields);
  if (field) return reply(field === axle ? '前后轮需要分开查。' : field === size
    ? '可看已有照片，保留小数、横线和末尾标记。不要靠近作业中的车辆。'
    : '相同的胎号也可能对应不同胎压，要核对实际胎种。', field);
  if (fits[fields.axle! + fields.tyre!]?.[index] !== fields.size) {
    return reply('随车表中没有匹配这个轮位、胎种和完整规格的组合。请核对胎侧标记与实际装车记录，不能套用邻近规格。');
  }
  const question = '东风 ' + model + ' ' + fields.axle + fields.size + fields.tyre + '胎压多少？';
  return { query: question, question };
}
