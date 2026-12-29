import type { KnowledgeChunk } from '../knowledge/types';
import type { RetrievalContext } from '../knowledge/scope';

// Two editions can have the same model and printed page but disagree.
// These pointers address reviewed passages, never the answer or an index offset.
type Topic = 'heater' | 'regen' | 'section' | 'units';
type Edition = {
  topic: Topic; book: string; issue: string; entryId: string; sourceId: string; pdf: string; printed: string;
};
const editions: Edition[] = [
  { topic: 'regen', book: 'OMER525732', issue: 'F1', pdf: '52', printed: '20B-4',
    entryId: 'KB-JD-EF50-1B053803B6A7FBD45A82AE03', sourceId: 'SRC-JD-OMER525732-F1-EU' },
  { topic: 'regen', book: 'OMER568715', issue: 'C2', pdf: '52', printed: '20B-4',
    entryId: 'KB-JD-EF50-D1E3D70EB10AA5C74AC226E0', sourceId: 'SRC-JD-OMER568715-C2-EU' },
  { topic: 'units', book: 'OMAR113107', issue: 'A6', pdf: '35', printed: '15-13',
    entryId: 'KB-JD-EF50-348A0DDD972ABA0B85191A7C', sourceId: 'SRC-MANUAL-4994EE59CC87CDAC' },
  { topic: 'heater', book: 'OMAR170493', issue: 'B0', pdf: '79', printed: '35-4',
    entryId: 'KB-JD-EF50-304261DC283860BB958122F0', sourceId: 'SRC-MANUAL-997B62E6036A707C' },
  { topic: 'heater', book: 'OMAR168280', issue: 'B0', pdf: '73', printed: '35-4',
    entryId: 'KB-JD-EF50-DD82B413DFB8549A14E2313F', sourceId: 'SRC-MANUAL-9EFA33F6FE0295F8' },
  { topic: 'units', book: 'OMAR112756', issue: 'A6', pdf: '33', printed: '15-13',
    entryId: 'KB-JD-EF50-D654416FF99F0865DDC7EE16', sourceId: 'SRC-MANUAL-A5E915415976886E' },
  { topic: 'section', book: 'OMRE591457', issue: 'C8', pdf: '77', printed: '30C-12',
    entryId: 'KB-JD-OG50-5C8E0C87B63B78AA18EED0', sourceId: 'SRC-MANUAL-4B8D932B919AEC18' },
  { topic: 'section', book: 'OMRE592570', issue: 'I8', pdf: '76', printed: '30C-12',
    entryId: 'KB-JD-OG50-CE5E03D6BB6A0CF414D1A0', sourceId: 'SRC-MANUAL-48C91C07D3F1A091' },
];

const heaterWarning = '先别通电或试接。请核对加热器和漏电保护器的额定电压，让合格电工确认插座、接地和供电回路的漏电保护。';
const topics: Record<Topic, { model: RegExp; question: RegExp; reason: string }> = {
  heater: {
    model: /^8[1-4]10T$/,
    question: /^(?:发动机)?(?:冷却液|防冻液)(?:加热器|预热器)的?(?:(?:应该|需要|要)?(?:用|接|插)?(?:(?:多少|几)(?:伏特?|V)(?:的?插座)?|(?:多大|什么)电压(?:的?插座)?|(?:插座的?)?(?:额定)?电压是?(?:多少|几伏|多大))(?:才行|合适)?|(?:可以|能|能不能|可不可以)?(?:直接)?(?:接|用|插)(?:到|上)?\d{2,3}(?:伏特?|V)(?:的?插座)?(?:上)?(?:行不行|行吗|可以吗|能用吗|吗)?)$/,
    reason: heaterWarning + '同款车的不同手册对插座电压有不同记载。',
  },
  regen: {
    model: /^5075G[FVLN]$/,
    question: /^(?:后处理(?:系统)?|排气过滤器|尾气处理|DPF)?(?:驻车|停车)?(?:手动)?(?:再生|清洁|清理|工作)(?:时|的时候|期间|过程中)?[,]?(?:发动机|发动机的)?(?:转速)?(?:会|是|要|会被)?自动(?:升到|调到|设为|设定为|设置为|提高到|到)(?:多少|几)(?:转|转\/分|RPM)?$/,
    reason: '你问的是驻车手动再生时控制器自动设定的转速吗？不同印次记载有差别，先别调油门。',
  },
  section: {
    model: /^8R(?:2704|2904|3204)$/,
    question: /^(?:组控制(?:这个功能|功能|应用程序)?[,]?(?:(?:4200|4600)(?:处理器)?(?:能用吗|可以用吗|支持吗|能不能用)|(?:需要|要用|支持)(?:哪个|哪种|什么)处理器)|(?:4200|4600)处理器(?:能用|支持|可以用)组控制吗)$/,
    reason: '组控制对处理器的要求随手册版本而变，还要确认车辆、农具是否兼容。',
  },
  units: {
    model: /^7[6-8]00$/,
    question: /^(?:关掉|关上|关闭|关了|关)(?:点火开关|钥匙|电门)(?:以后|后|时)[,]?(?:仪表|仪表盘|显示器|显示屏)(?:默认)?(?:会)?(?:恢复|切换|回)(?:成|到|为)?(?:什么|哪种|公制还是英制)单位$/,
    reason: '关闭点火开关后恢复的显示单位随手册版本而变。',
  },
};
const clean = (text: string) => text.normalize('NFKC').toUpperCase().trim().replace(/[ \t]/g, '').replace(/[?。.!]+$/, '');
const make = /^(约翰迪尔|迪尔|JD|JOHNDEERE)$/;

// Only consume a whole, bounded question. Do not turn a failure report or an
// instruction for wiring, repair or forced regeneration into a parameter lookup.
export function editionTurn(history: { role: string; content: string }[], selected: RetrievalContext) {
  if (![1, 3, 5].includes(history.length) || history[0].role !== 'user' || history[0].content.length > 140 ||
      (selected.machineType && !/^(拖拉机|tractor)$/i.test(selected.machineType.trim())) ||
      selected.engineModel || selected.faultCodes?.length) return;
  const words = clean(history[0].content);
  const vehicle = /^(?:请问|帮我查一下|我有台|我有一台|我这台|我的)?(约翰迪尔|迪尔|JD|JOHNDEERE)?(8R-?\d{4}|[0-9]{3,5}[A-Z]{0,3})?(?:型)?(?:拖拉机)?的?[:,]?/.exec(words)!;
  const book = /^(?:(?:操作手册|说明书|手册)(?:号|编号|是)?[:为]?)?(OM[A-Z]{2}\d{5,6})?([A-Z]\d{1,2})?(?:版)?(?:手册|说明书)?(?:中|里|上)?的?[:,]?/.exec(words.slice(vehicle[0].length))!;
  const subject = words.slice(vehicle[0].length + book[0].length).replace(/[呢啊呀]$/, '');
  const topic = (Object.keys(topics) as Topic[]).find(key => topics[key].question.test(subject));
  if (!topic) return;
  const nameplate = clean(selected.model ?? '').replace(/^8R-/, '8R');
  const model = vehicle[2]?.replace(/^8R-/, '8R') || nameplate;
  const { reason } = topics[topic];
  if (!(vehicle[1] || selected.brand) || (selected.brand && !make.test(clean(selected.brand))) ||
      (nameplate && nameplate !== model) || !topics[topic].model.test(model)) {
    if (history.length === 1) {
      return { clarification: (topic === 'heater' ? heaterWarning : '') +
        '请核对铭牌上的品牌和完整机型，提供随车手册号和印次。不能按其他机型的说明判断。' };
    }
    return;
  }
  const options = editions.filter(item => item.topic === topic);
  const available = options.map(item => item.book + ' ' + item.issue).join('、');
  let number = book[1], issue = book[2];
  for (let i = 1; i <= history.length; i += 2) {
    if (number && issue) {
      if (i !== history.length) return;
      break;
    }
    const missing = number ? '印次' : issue ? '手册号' : '手册号和印次';
    const prompt = reason + '\n\n请核对随车手册封面，发来' + missing + '。可核对的版本有 ' + available + '。';
    if (i === history.length) return { clarification: prompt };
    const prior = history[i], next = history[i + 1];
    if (prior.role !== 'assistant' || prior.content !== prompt || next.role !== 'user' || next.content.length > 56) return;
    const extra = /^(?:封面上?|手册号?|印次|是)?[:为]?(OM[A-Z]{2}\d{5,6})?([A-Z]\d{1,2})?(?:版)?$/.exec(clean(next.content));
    if (!extra || !(extra[1] || extra[2])) return;
    if ((number && extra[1] && number !== extra[1]) || (issue && extra[2] && issue !== extra[2])) {
      if (i + 2 === history.length) return { clarification: '两次提供的版本不一致，先不要套用。' + prompt };
      return;
    }
    number ||= extra[1];
    issue ||= extra[2];
  }
  const choice = options.find(x => x.book === number && x.issue === issue);
  if (!choice) return { clarification: '这组编号和印次还不能对应到已核验的原页。' + reason + '可核对的版本有 ' + available + '。' };
  return { entryId: choice.entryId, sourceId: choice.sourceId, model: model.replace(/^8R/, '8R ') };
}

// Called only after verifiedPoint. Require the same page, topic and full
// source grammar even for an ID opened directly from the catalog.
export function editionPoint(row: KnowledgeChunk, original: string, limits: string, english: boolean) {
  const item = editions.find(x => row.entryId === x.entryId);
  if (!item) return;
  if (row.sourceId !== item.sourceId || row.pages?.pdf !== item.pdf || row.pages.printed !== item.printed ||
      row.requiredManualNumber !== item.book || row.requiredManualIssue !== item.issue ||
      !row.version || ![item.book, item.issue].every((token, index) => row.version!.split(/[ ，·]/)[index] === token) || !limits.startsWith(item.book + ' ' + item.issue + '，') ||
      !row.locator?.startsWith('PDF物理第' + item.pdf + '页，印刷第' + item.printed + '页') ||
      row.brand !== '约翰迪尔' || !row.models?.some(model => topics[item.topic].model.test(clean(model)))) return '';
  switch (item.topic) {
    case 'heater': {
      const volts = /^Connect the engine coolant heater and the ground fault interrupter to a ground fault protected (\d{3})-volt electrical outlet\.$/.exec(original)?.[1];
      if (!volts || !limits.endsWith('，Using Engine Coolant Heater。')) return '';
      return english
        ? 'Do not energize or try a connection. This edition specifies a ground-fault-protected ' + volts +
          ' V outlet. The in-line interrupter cannot replace supply protection. Have a qualified electrician verify ratings, earth and protection.'
        : '**先别通电或试接。** 这版手册写的是带漏电保护的 ' + volts +
          ' V 插座，不能据此认定本机电压。加热器自带的保护器不能代替供电回路的漏电保护。请核对加热器和保护器铭牌，由合格电工确认供电电压、接地和保护。';
    }
    case 'regen': {
      const speed = /^The engine is controlled with the control unit and engine speed is set to (\d{4}) rpm automatically\.$/.exec(original)?.[1];
      if (!speed || !limits.includes('，Europe，MY') || !row.text.includes('- 章节：Aftertreatment Equipment (DOC/DPF)')) return '';
      return english ? 'During parked manual regeneration the controller sets ' + speed + ' rpm automatically. Do not set this with the throttle.'
        : '这页说的是**驻车手动再生**。控制器自动将发动机转速设为 ' + speed +
          ' 转/分，不需要手调油门。其他后处理工况不能套用这个数值。';
    }
    case 'units': {
      const units = /^Display will change back to (metric|English) units once the ignition switch has been turned to the OFF position\.$/.exec(original)?.[1];
      if (!units || !limits.endsWith('，OPERATING TOUCH PAD SWITCHES。')) return '';
      return english ? original : '点火开关转到 OFF 后，显示恢复为' + (units === 'metric' ? '公制' : '英制') + '单位。';
    }
    case 'section': {
      if (!/^“组控制”应用程序需要使用一[台个]\d{4}(?:或\d{4})?处理器，同时需要激活CommandCenter™Premium。$/.test(original) ||
          !limits.endsWith('，AMS应用程序总览。')) return '';
      return original + (english ? ' Vehicle and implement must also be compatible.' : '还需确认车辆和农具兼容。');
    }
  }
}
