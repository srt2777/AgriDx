import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from './conversation';

const assembled = /拼装|手搓|小厂拼|自己(?:拼|攒|组装|焊|造)|自制|自攒|改装|换装|移植|改过|改成|换过发动机|配错/;
export const customBuildMentioned = (text: string) => assembled.test(text);

const engineFamilies = [
  { tractor: /^ME30[04]$/i, engines: ['JD390', 'ZN390T'] },
  { tractor: /^ME32[04]$/i, engines: ['TY395'] },
  { tractor: /^ME35[04]$/i, engines: ['SL3100ABT'] },
];

// ME30/35, page 8. The names in a comparison or a correction
// cannot by themselves identify which engine is installed.
export function matchingCompactEngine(machine: string, supplied: readonly string[]) {
  const variants = engineFamilies.find(group => group.tractor.test(machine));
  return !!variants && new Set(supplied).size === 1 && variants.engines.includes(supplied[0]);
}

/** A donor model identifies a reference, never the configuration of a
 * different vehicle. This handles parts selection only, not a live fault. */
export function nonstandardPartQuestion(text: string, model?: string): DiagnosticReply | undefined {
  const t = text.normalize('NFKC').replace(/\s/g, '');
  if (/不是(?:拼装|改装|手搓|自制)|没(?:有)?改|异常|不动|升不|抬不|举不|漏|喷|伤|烫|失灵|失控|被压|抖|响|冒烟|发热|怎么装|怎么改|调压|拆|失火|方向|刹车|故障码|报警/.test(t)) return;
  const custom = customBuildMentioned(t);
  if (custom && /螺栓|力矩|扭矩|油品|机油|液压油|润滑油/.test(t) &&
      !/油泵/.test(t) && /扭矩|力矩|规格|什么油|黏度|粘度|加多少/.test(t)) {
    return {
      topic: '实装部件核对', supportLevel: 'none', causes: [], suggestions: [],
      understanding: '改装或拼装后，原车手册的用油或紧固参数可能已不适用。请先按实装总成的标识和装配记录核对，不要套用相近机型的数值。非法拼装的拖拉机禁止使用。',
      questions: [{ text: '要核对的是哪个部位，现有资料里能看到该总成的厂牌和型号吗？' }],
      sourceNote: '通用安全提示，实装配置待核对。',
    };
  }
  if (!/(?:液压|提升)油?泵/.test(t) ||
      !/型号|旋向|能不能用|能用吗|通用|配哪|配什么|选什么|用什么|照搬|行不行|照着|参照|选哪/.test(t)) return;
  if (!custom) {
    const engines = t.toUpperCase().match(/(?<![A-Z0-9_-])(?:JD390|ZN390T|TY395|SL3100ABT)(?![A-Z0-9_-])/g);
    if (!model || !/^ME3[025][04]$/i.test(model) || !engines?.length || matchingCompactEngine(model, engines)) return;
    return {
      topic: '液压泵配置', supportLevel: 'none', causes: [], suggestions: [],
      understanding: '所报发动机和整车型号无法对应到唯一的原配液压泵。不要按相似型号选泵或试装。',
      questions: [{ text: '请核对已有照片或装配记录，实装的发动机完整型号是什么？' }],
      sourceNote: '实装配置待核对。',
    };
  }
  return {
    topic: '实装液压泵核对', supportLevel: 'none', causes: [], suggestions: [], questions: [],
    understanding: '先不要照搬另一台车的液压泵型号。即使发动机相同，也要核实泵的旋向、轴端、安装接口和液压系统要求。请把已有的发动机、旧泵铭牌照片和装配记录交给维修人员核对。不要试装、启动或拆管。非法拼装的拖拉机禁止使用。',
    sourceNote: '通用安全提示，实装配置待核对。',
  };
}

// ME300 and ME304 each have two possible engines in the same manual.
// Ask for the installed engine before looking up a pump or rotation. A bare
// engine code is accepted only as the direct reply to this one question.
const pumpPrompt = '发动机铭牌上完整的型号是什么？';
const pumpLabel = (machine: string) => machine + ' 液压泵';
export function compactPumpInquiry(history: readonly DiagnosticHistoryMessage[], machine: string) {
  const last = history.at(-1);
  if (last?.role !== 'user') return;
  const prev = history.at(-2);
  const label = pumpLabel(machine);
  const answering = prev?.role === 'assistant' && prev.content.includes(pumpPrompt) && prev.content.includes(label);
  const request = answering ? history.at(-3) : last;
  if (request?.role !== 'user') return;
  const clean = (v: string) => v.normalize('NFKC').toUpperCase().replace(/[，,。\s?！!:：]/g, '');
  const topic = clean(request.content).replace(/^(?:请问|查下|查一下|帮我查一下)?(?:东方红|YTO)?/, '').replace(new RegExp('^' + machine), '');
  const id = '(?:ZN390T|JD390)';
  const engine = new RegExp('^(?:配|配套|装的|装|搭载)?(?:发动机|柴油机)?(?:铭牌)?(?:上)?(?:型号)?(?:为|是)?(' + id + ')(?:发动机|柴油机)?');
  // Anchored positive vocabulary keeps actual leaks, repairs, aftermarket
  // substitutions and mixed-machine questions with the ordinary safety route.
  const unsure = /^(?:(?:柴油机|发动机)(?:型号|铭牌)?|铭牌)(?:不清楚|不知道|不确定|看不清|没看清|没了)/;
  const target = topic.replace(unsure, '').replace(engine, '');
  if (!/^(?:的|这台车的|原配的?|手册里?的?)?(?:用的?|配的?|装的?|配什么|用什么|配哪种|用哪种)?(?:液压泵|液压油泵|提升泵|提升油泵)(?:是|的|用|用的|配|配的)?(?:什么型号|型号|哪种型号|用哪种|哪一款|哪种|旋向|向哪边转|左旋还是右旋|转向|编号)?(?:是多少|是什么|多少|是啥|是哪种|是哪个|吗|呢|啊)?$/.test(target)) return;
  const initial = topic.match(engine)?.[1];
  const answer = answering && !initial ? clean(last.content).match(new RegExp(engine.source + '$'))?.[1] : undefined;
  if (unsure.test(topic) || answering && !answer) {
    if (!unsure.test(topic) && !/^(?:(?:JD390|ZN390T)(?:还是|或)(?:JD390|ZN390T))?(?:分不清|不知道|不清楚|没看到|没看清|看不清|没有铭牌|铭牌没了|铭牌看不清|不确定|随便给一个|不用问随便给一个|不知道啊)$/.test(clean(last.content))) return;
    const reply: DiagnosticReply = {
      topic: label, supportLevel: 'none', causes: [], suggestions: [], questions: [],
      understanding: '先不要按整车型号买泵。请用已有发动机铭牌照片、随车资料或维修记录核实型号，再让维修人员比对泵的旋向和轴端。无需开机试验。',
      sourceNote: '配套柴油机尚未确认。',
    };
    return { reply };
  }
  const selected = initial ?? answer;
  if (!selected) {
    const reply: DiagnosticReply = {
      topic: label, understanding: label + '要按配套柴油机区分型号和旋向。只看整车型号还不能选泵。',
      supportLevel: 'none', causes: [], suggestions: [], questions: [{ text: pumpPrompt }],
      sourceNote: '按已有铭牌记录核对，无需起动或拆机。',
    };
    return { reply };
  }
  const question = '东方红 ' + machine + ' 配 ' + selected + ' 发动机的液压泵型号和旋向';
  return { query: question, question };
}

/** Keep live pressure work out of catalogue and part-number lookups. */
export function pumpServiceRisk(question: string) {
  const t = question.normalize('NFKC').replace(/\s+/g, '');
  if (/(?:拆|松|卸|拧开|断开)[^，。！？]{0,9}(?:喷油管|喷油器油管|高压(?:燃油|柴油|油)管)|(?:喷油管|喷油器油管|高压(?:燃油|柴油|油)管)[^，。！？]{0,9}(?:拆|拧|松开|卸|断开)/.test(t)) return 'line';
  // 冷却液压力盖 contains 液压 across a word boundary. Keep any
  // separate hydraulic pressure request in the same report.
  const hydraulic = t.replace(/(?:冷却液|防冻液|水箱|散热器)(?:的)?压力盖/g, '水箱盖');
  if (/(?:泵|液压|提升器|溢流阀|安全阀)/.test(hydraulic) &&
      /(?:压力|泵压|油压|溢流阀|安全阀).{0,10}(?:调高|调大|往上调|拧紧|加大|上调|提高|拧大)|(?:调高|调大|加大|往上调|上调|提高|拧大).{0,10}(?:压力|泵压|油压|溢流阀|安全阀)/.test(hydraulic)) return 'setting';
}

/** An inexpensive factory build is not by itself a modified tractor.
 * Ask for one missing identifier. Do not infer a lubricant from appearance. */
export function smallTractorOilInquiry(history: readonly DiagnosticHistoryMessage[]): DiagnosticReply | undefined {
  const t = history.at(-1)?.content.normalize('NFKC').replace(/\s/g, '') ?? '';
  const verify = '按已有的铭牌照片或随车记录看，前桥是带驱动的，还是只负责转向？';
  const reply = (understanding: string, question?: string): DiagnosticReply => ({
    topic: '实装总成用油', understanding, supportLevel: 'none', suggestions: [], causes: [],
    questions: question ? [{ text: question }] : [], sourceNote: '只核对适用资料，尚未给出用油参数。',
  });
  if (history.at(-2)?.role === 'assistant' && history.at(-2)?.content.includes(verify)) {
    const a = t.replace(/[，。！？,.?!]/g, '');
    if (/^(?:是|这台是)?(?:四驱|四轮驱动|带驱动|前桥带驱动|只负责转向|只转向|不带驱动|两驱|后驱)$/.test(a)) {
      return reply('已记下你说的前桥类型。驱动形式本身还不能确定油品，中央传动、轮边或转向机构也可能各有要求。',
        '有这根前桥的厂家、型号或配套说明书吗？只说手头已有的记录就好。');
    }
    if (/^(?:不清楚|不知道|没资料|看不清|没铭牌|没有)$/.test(a)) {
      return reply('先不要加油或混油。请供货方或维修人员按实装前桥和对应油腔核实规格，不能按相似拖拉机猜。');
    }
  }
  if (!/(?:小四轮|小型拖拉机|小拖拉机|手扶|小厂|单缸|拼装|手搓|自制|自己(?:焊|攒|拼|造)|杂牌|没(?:有)?铭牌|铭牌.{0,6}(?:看不清|锈|丢))/.test(t) ||
      !/(?:加|用|换|添|补|选|买)(?:哪种|啥|什么|哪样|多少)(?:机|齿轮|润滑|液压)?油|(?:机油|齿轮油|液压油|润滑油|用油).{0,5}(?:牌号|黏度|粘度|规格|型号|加多少|用多少)/.test(t) ||
      /漏|伤|响|烫|起火|着火|冒|抖|热|坏|报警|加错|没油|不动|发红|油灯|压力|怎么拆|调压|刹车|制动|故障|突然|继续|能开|能用|转向失|能走|带压|运转|缺|见底|试车|开锅|开盖|[a-z\d]/i.test(t)) return;
  if (/前桥/.test(t)) {
    return reply('先核实前桥结构和要加油的部位。只知道是小拖拉机，不能确定前桥油品或用量。核实前不要混加。', verify);
  }
  const part = t.match(/变速箱|液压系统|提升器|后桥|喷油泵|发动机|柴油机/)?.[0];
  if (part) return reply('要按实际装车的' + part + '和对应油腔查资料。整车外观、售价或相近机型都不能确定用油规格。先不要混加。',
    '现有记录里有' + part + '的厂家和型号吗？');
  return reply('不同油腔可能使用不同油品。先不要凭颜色、价格或相似机型补油。', '你想问发动机、变速箱、车桥，还是液压系统的用油？');
}
