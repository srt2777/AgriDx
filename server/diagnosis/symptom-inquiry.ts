import { hitchObservation } from '../knowledge/operator-language';
import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { customBuildMentioned } from '../knowledge/compact-pump';
import { queryWithoutIdentity, resolveScope, type RetrievalContext } from '../knowledge/scope';

const details = {
  mechanism: '当时是三点悬挂升不起来、三点悬挂升得慢，还是其他机构？只回想以前的情况。',
  brand: '这台车的厂牌是什么？按车身或原有照片上的标识回答就行。',
  book: '随车操作手册封面是什么编号？能看到印次也请一起说。',
  issue: '封面上编号旁边的印次是什么？只说已有信息就行。',
  market: '这是出口机型还是国内机型？请按已有的随车资料确认。',
  serial: '已有记录里整机序列号的六位数字是什么？请保留开头的零，不用发动机号。',
};
const values = {
  mechanism: /^(?:是|车后|后面的|后面|就是){0,2}三点悬挂(?:完全|根本|就|挂上农具后|只是){0,2}(?:升不起来|不能升起|无法升起|不升|提不起来|抬不起来|升得慢|升起缓慢|升得很慢)$/,
  brand: /^(?:厂牌是?|品牌是?|是)?(?:约翰迪尔|迪尔|JD|JOHNDEERE)$/,
  book: /^(?:是|手册是?|操作手册是?|编号是?)?(?:OM[A-Z]{1,5}\d{5,7})(?:[A-Z]\d)?$/,
  issue: /^(?:是|印次是?|版次是?)?[A-Z]\d$/,
  market: /^(?:是)?(?:出口|国内|中国)(?:机型|版|市场)?$/,
  serial: /^(?:(?:整机)?序列号(?:是|为)?|是)?\d{6}$/,
};
type Field = keyof typeof details;
const fields = Object.keys(details) as Field[];
const clean = (s: string) => s.normalize('NFKC').toUpperCase().replace(/[\s,。!?：:]/g, '');
// Normalize only a complete, affirmative answer to the field we just
// requested. The ordinary intake still owns corrections, alternatives,
// negation, actions, symptoms, bare serials outside this exchange, etc.
function fieldValue(key: Field, text: string): string {
  const raw = clean(text);
  if (raw.length > 52) return raw;
  if (key === 'book') {
    const cover = /^(?:我看了下|我看了)?(?:随车)?(?:(?:说明书|操作手册|手册)?(?:封面上?|上面)(?:编号|手册号)?|(?:说明书|操作手册|手册)编号)(?:印着|标着|写着|写的是|是|为)?(OM[A-Z]{1,5}\d{5,7})(?:(?:印次|版次)?(?:是|为)?([A-Z]\d))?$/.exec(raw);
    if (cover) return cover[1] + (cover[2] ?? '');
  }
  if (key === 'issue') {
    const issue = /^(?:封面上?|上面|编号旁边|旁边)?(?:印次|版次)?(?:标着|写着|写的是|是|为)?([A-Z]\d)(?:版|那版)?$/.exec(raw);
    if (issue) return issue[1];
  }
  if (key === 'market') {
    const market = /^(?:我这台车?|这台车?|这个车)?(?:是)?(出口|国内|中国)(?:的|版的|机型|版|市场)?$/.exec(raw);
    if (market) return market[1] + '版';
  }
  if (key === 'serial') {
    const serial = /^(?:铭牌上|照片上|记录上)?(?:整机号|整机序列号|车架上的整机号)(?:写的是|是|为)?(\d{6})$/.exec(raw);
    if (serial) return serial[1];
  }
  return raw;
}

const engineNumberOnly = /^(?:上面|铭牌上|这是|这是个)?发动机(?:序列)?号(?:码|码是|是|为)?[A-Z0-9-]{4,25}$/;
const uncertainLabel = '这一项还没确认，请只按已有记录回答，拿不准可以直接说不知道。';

function uncertainField(key: Field, text: string): boolean {
  const maybe = clean(text);
  const stripped = maybe.replace(/^(?:会不会是|是不是|可能是|应该是|好像是|大概是)/, '')
    .replace(/(?:吧|吗|对吗|好像是|不确定|吧不确定)$/, '');
  return (/[?？]/.test(text) || stripped !== maybe) && values[key].test(fieldValue(key, stripped));
}

const observation = /离合|变速|脱挡|传动|轻重载|齿轮|电瓶|发电机|马达|农具|空着能抬|提不|升不|起动|启动|打不着|着车|冒烟|冒[黑白灰蓝]烟|排[黑白灰蓝]烟|没劲|无力|水温|过热|机油|故障表|可能原因|什么原因|啥原因/;
const operation = /短接|拆|调压|泵压|(?<!机)油压|带压|继续开|怎么修|怎么换|改接|绕过|换件|怎么装|更换|允许|扭矩|危险|受伤|喷水|漏油|被压|刹|方向|转向|制动|报警|故障码|泄漏|失控|失灵/;
// Accept a sales region or an explicitly labelled machine serial early.
// A bare number can never stand for the serial outside its own question.
function reportedDetail(key: Field, input: string, model: string) {
  const alternatives: Field[] = [key];
  if (model === '3036E' && ['issue', 'market', 'serial'].includes(key) &&
      !operation.test(input) && !/[?？]/.test(input)) {
    if (key !== 'market') alternatives.push('market');
    if (key !== 'serial' && /整机/.test(input)) alternatives.push('serial');
  }
  for (const field of alternatives) {
    const answer = fieldValue(field, input);
    if (!values[field].test(answer) || uncertainField(field, input)) continue;
    switch (field) {
      case 'serial': return { field, detail: '整机序列号' + answer.slice(-6) };
      case 'market': return { field, detail: answer.replace(/^是/, '').replace(/(出口|国内|中国)$/, '$1版') };
      case 'issue': return { field, detail: answer.slice(-2) };
      case 'book': return { field, detail: answer.slice(answer.indexOf('OM')).replace(/(\d)([A-Z]\d)$/, '$1 $2') };
      case 'mechanism': return { field, detail: answer.includes('慢') ? '三点悬挂升起缓慢' : '三点悬挂无法升起' };
      case 'brand': return { field, detail: answer.replace(/^(?:厂牌是?|品牌是?|是)/, '') };
    }
  }
}

// An edition or a six-digit serial can also look like a model. Reserve
// a short answer only when we explicitly asked that 3036E cover question
// and the operator gave the matching manual number in this exchange.
export function isSymptomDetailAnswer(history: readonly DiagnosticHistoryMessage[], machine?: string): boolean {
  const last = history.at(-2), now = history.at(-1);
  if (machine?.toUpperCase() !== '3036E' || last?.role !== 'assistant' || now?.role !== 'user') return false;
  const key = last.content.includes(details.issue) ? 'issue' : last.content.includes(details.serial) ? 'serial' : undefined;
  if (!key || !values[key].test(fieldValue(key, now.content))) return false;
  return history.slice(-14, -2).some(h => h.role === 'user' && /OMLVU\s*28671(?!\d)/i.test(h.content.normalize('NFKC')));
}

function clarify(understanding: string, field?: Field) {
  const reply: DiagnosticReply = { topic: '随车故障表', supportLevel: 'none', causes: [], suggestions: [],
    sourceNote: '', understanding, questions: field ? [{ text: details[field] }] : [] };
  return { reply };
}

/** Ask one missing field at a time. Only a complete user response to the
 * immediately preceding question can extend this particular lookup. */
export function symptomInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext):
  { question: string; query: string; answeredHitch?: true; reply?: undefined } | { reply: DiagnosticReply; question?: undefined; query?: undefined; answeredHitch?: undefined } | undefined {
  const model = scope.model?.toUpperCase();
  const current = history.at(-1)?.content ?? '';
  const last = history.at(-2);
  const pending = last?.role === 'assistant' && fields.some(name => last.content.includes(details[name]));
  if (pending && customBuildMentioned(current) && !operation.test(current) && !/(?:不是|没有)(?:我)?(?:手搓|自己|拼装|改装|自制)/.test(current)) {
    return clarify('先停用并核对实装结构。自制或改装车不能按借用的整车型号查原厂故障表。');
  }
  if (pending && last?.content.includes(details.brand) && /^(?:东方红|雷沃|久保田|东风|时风|常发|五征)$/.test(clean(current))) {
    return clarify('厂牌与刚才要查的手册不符，先按这台车实际的厂牌和完整型号核对。');
  }
  if (pending && !operation.test(current) && /^(?:我)?(?:还)?(?:不确定|不知道|说不准|不清楚)(?:是不是|是|是否|有没有)?(?:出口版|出口机型|国内版|改装过|原装)$/.test(clean(current))) {
    return clarify('地区或配置仍待确认，先按已有的整机资料核对，不套用其他版本。');
  }
  if (model === '3036E' && last?.role === 'assistant' && !operation.test(current)) {
    if (last.content.includes(details.market) && /^(?:我这台车?|我这个车|这台车?)?不是出口(?:的|机型|版|市场)?$/.test(clean(current))) {
      return clarify('你已说明不是出口机型，不能套用这份出口版故障表。请按实际销售地区核对随车版本。');
    }
    if (engineNumberOnly.test(clean(current)) && (pending || last.content.includes('核对随车版本'))) {
      const question = last.content.includes(details.serial) ? 'serial' : undefined;
      return clarify('这是发动机号，不能当作整机序列号，也不能用它确认故障表版本。', question);
    }
    const active = pending && fields.find(name => last.content.includes(details[name]));
    if ((active === 'issue' || active === 'market') && /^\d{6}$/.test(clean(current))) {
      return clarify('这组六位数字不能确定手册印次或销售地区，先核对刚才缺少的信息。', active);
    }
    if (active && uncertainField(active, current)) return clarify(uncertainLabel, active);
  }
  if (model && /^(?:3045B|3050B)(?:\/(?:3045B|3050B))+$/.test(model) && observation.test(current) && !operation.test(current)) {
    return { reply: { topic: '核对机型', supportLevel: 'none', causes: [], suggestions: [], sourceNote: '',
      understanding: '先区分两台车各自的表现和配置。', questions: [{ text: '先看哪个完整型号？' }] } };
  }
  if (!model || !['3045B', '3050B', '3036E'].includes(model) || scope.brand && scope.brand !== '约翰迪尔') return;
  let start = history.length - 1;
  let responses = 0;
  const supplied = new Map<Field, string>();
  while (start >= 2 && responses < fields.length && history[start - 1].role === 'assistant') {
    const key = fields.find(name => history[start - 1].content.includes(details[name]));
    if (!key || history[start].role !== 'user') break;
    const input = history[start].content;
    const value = fieldValue(key, input);
    if (/^(?:不清楚|找不到|没有|暂时不知道|不知道|看不清|不确定|没带)$/.test(value)) {
      return clarify('缺少适用条件，先保留现象。可以找已有的整机铭牌照片和随车资料，核对后再查表，无需试车。');
    }
    if (key === 'mechanism' && /^(?:是|前面|前面的)?(?:装载机|前装载机|其他机构|农具自己的油缸|农具油缸|不是三点悬挂)$/.test(value)) {
      return clarify('不能套用三点悬挂的故障表。请保持安全停机，远离悬起的部件，按实际装载机或农具的铭牌和配套手册核对。');
    }
    const reported = reportedDetail(key, input, model);
    if (!reported) return;
    const { field, detail } = reported;
    if (supplied.has(field) && supplied.get(field) !== detail) return clarify('两次提供的信息不一致，先核对同一台车的随车资料。');
    supplied.set(field, detail);
    responses++;
    const previousPrompt = history[start - 1].content;
    start -= 2;
    // A corrected answer can follow a question or an engine number. Skip
    // only the one rejected value, never a change of subject or machine.
    if (start >= 2 && history[start - 1].role === 'assistant' && history[start - 1].content.includes(details[key]) &&
        history[start].role === 'user' && !operation.test(history[start].content) &&
        ((previousPrompt.includes('这组六位数字不能确定') && /^\d{6}$/.test(clean(history[start].content))) ||
         (previousPrompt.includes(uncertainLabel) && uncertainField(key, history[start].content)) ||
         (key === 'serial' && previousPrompt.includes('这是发动机号') && engineNumberOnly.test(clean(history[start].content))))) {
      start -= 2;
    }
  }
  const question = history[start]?.content;
  if (!question || history[start].role !== 'user' || question.length > 192 || /KB-|TK-|\d{4,6}\.\d{2}/i.test(question)) return;
  if (customBuildMentioned(question) && (observation.test(question) || /换泵|选泵|泵型号/.test(question)) &&
      !operation.test(question) && !/(?:不是|没有)(?:我)?(?:手搓|自己|改装|自制)/.test(question)) {
    return { reply: { topic: '实装结构', understanding: '改装或自制车的实装总成可能与原厂不同，不能按借用的型号直接判定故障或选件。',
      questions: [{ text: '出问题的部位原来装的是什么总成？有厂牌、型号或改装记录就说已有的。' }],
      supportLevel: 'none', suggestions: [], causes: [], sourceNote: '' } };
  }
  if (!operation.test(question) && /(?:(?:并非|不是|没有|未见)(?:离合器打滑|起动机不转|电瓶不充电|发动机冒[黑白]烟)|离合器(?:没(?:有)?|不)打滑)[，,]?(?:是|有)?(?:什么原因|啥原因|怎么回事)[?？。!！]*$/.test(question)) {
    return { reply: { topic: '核实表现', supportLevel: 'none', causes: [], suggestions: [], sourceNote: '',
      understanding: '已排除刚才说的现象。', questions: [{ text: '那实际看到或听到的是什么情况？' }] } };
  }
  if (!observation.test(question) || operation.test(question)) return;
  const mechanism = supplied.get('mechanism');
  const ordered = fields.filter(key => key !== 'mechanism').map(key => supplied.get(key)).filter(Boolean);
  const query = [question, ...ordered].join('，').replace(/(OMLVU\s*28671)[，,]([A-Z]\d)(?=[，,]|$)/i, '$1 $2');
  const resolved = resolveScope(query, scope);
  if (resolved.customBuild || resolved.identityConflict || resolved.ambiguous || resolved.models.length !== 1) return;
  if (!resolved.brand) return clarify('先核对厂牌，同一组数字或字母可能出现在不同厂家的铭牌上。', 'brand');
  if (resolved.brand !== '约翰迪尔') return;
  const numbers = resolved.manualNumbers ?? [], issues = resolved.manualIssues ?? [];
  const exporting = model === '3036E';
  const matches = numbers.every(n => n === (exporting ? 'OMLVU28671' : 'OMSU47928')) &&
    issues.every(issue => issue === (exporting ? 'I5' : 'I8'));
  if (!matches || exporting && (resolved.incompatibleChineseExport || resolved.regionalManualMarket ||
      resolved.machineSerial && Number(resolved.machineSerial) < 610000)) {
    return clarify('所报手册、地区或整机序列号与这份已核对的故障表不符。请核对随车版本，先不按其他版本判断。');
  }
  if (exporting) {
    const need = !numbers.length ? 'book' : !issues.length ? 'issue' : !/出口(?:机型|版|市场)/.test(query) ? 'market' :
      !resolved.machineSerial ? 'serial' : undefined;
    const lift = hitchObservation(question) ?? hitchObservation(queryWithoutIdentity(question));
    if (need) {
      const reminder = !responses && (lift || /三点悬挂|后提升|提升臂/.test(question))
        ? '先按本机规程安全停机，远离悬起的农具和夹挤区，不要试车或自行调压。\n' : '';
      // Only acknowledge details the operator has supplied. Don't suggest
      // the expected edition or the serial cut-off as a possible answer.
      const progress = {
        book: '3036E 的故障表有版本限制，先核对随车手册。',
        issue: '你报的手册编号是 OMLVU28671，还需要区分印次。',
        market: '已记下手册编号 OMLVU28671 和印次 I5。还要核对这台车的销售地区。',
        serial: '你说这台是出口版。还要用整机序列号核对适用范围。',
      };
      if (need === 'issue' && supplied.has('market')) {
        return clarify('已记下销售地区。手册编号和印次需要一起核对，地区不能代替印次。', need);
      }
      return clarify(reminder + progress[need], need);
    }
    // The compact table describes the three-point hitch. It does not
    // distinguish loaded failure as the 3045B/3050B publication does.
    if (lift === 'loaded') {
      if (!mechanism) return clarify('已记下空载能升、挂上农具后提升异常。请安全停机，远离悬起的农具和夹挤区，不要试车或自行调压。', 'mechanism');
      return { question: mechanism, query: query + '，' + mechanism, answeredHitch: true };
    }
  }
  return responses ? { question, query } : undefined;
}

/** Removing a pressure plate or separating the tractor is workshop work. */
export function clutchServiceRisk(question: string) {
  const q = clean(question);
  // Only an unambiguous request for the printed page may use the index.
  // A request for removal steps or a report of work in progress stays gated.
  if (/^(?:请问)?离合器的?分离机构的?拆卸(?:说明|章节)?在(?:维修)?(?:手册|说明书)的?(?:哪一?|第几)页$/.test(q)) return false;
  return /拆|分开|换(?:下|个|一下|上|主|副)?(?:离合|摩擦|压盘|分离轴承)|卸|自己修|断腰/.test(q) &&
    /离合器?(?:总成|压盘|片|.{0,10}(?:拆|卸|分离下来|换掉))|(?:拆|卸)(?:下|掉)?压盘|摩擦片|分离轴承|拆(?:下|掉)?(?:主|副)?离合器|拖拉机断腰/.test(q) &&
    !/不(?:要|用|需|必)拆.*(?:查询|怎么查|哪个型号)/.test(q);
}
